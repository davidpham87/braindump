#!/usr/bin/env python3
"""BDVB v1 (Braindump Vector Blob) encoder/decoder and compression utilities.

Binary format (all integers and floats little-endian):
  0..4   : b"BDVB"
  4..6   : uint16 version = 1
  6..8   : uint16 flags (bit 0 = has_search_vectors, bit 1 = has_clustering_vectors)
  8..12  : uint32 num_docs (N)
  12..14 : uint16 dim (D in {128, 256, 512, 768})
  14..15 : uint8  dtype_code (0=float32, 1=float16, 2=int8)
  15..16 : uint8  reserved = 0
  16..20 : uint32 meta_json_len (L)
  20..20+L : UTF-8 compact JSON metadata (separators=(",", ":"))
  pad    : (4 - ((20 + L) % 4)) % 4 zero bytes (4-byte alignment)
  Block 1 (if flags & 1): search_vectors (N x D), padded to 4-byte boundary
  Block 2 (if flags & 2): clustering_vectors (N x D), padded to 4-byte boundary
"""

from __future__ import annotations

import gzip
import json
import lzma
import struct
import zlib
from pathlib import Path
from typing import Any, Dict, Optional, Tuple, Union

import brotli
import numpy as np
import zstandard

MAGIC = b"BDVB"
VERSION = 1
HEADER_STRUCT = struct.Struct("<4sHHIHBBI")
HEADER_SIZE = HEADER_STRUCT.size  # 20 bytes

VALID_DIMS = (128, 256, 512, 768)
FLAG_SEARCH_VECTORS = 1
FLAG_CLUSTERING_VECTORS = 2

DTYPE_TO_CODE: Dict[str, int] = {
    "float32": 0,
    "float16": 1,
    "int8": 2,
}
CODE_TO_DTYPE: Dict[int, str] = {v: k for k, v in DTYPE_TO_CODE.items()}


def _pad4_len(n_bytes: int) -> int:
    return (4 - (n_bytes % 4)) % 4


def truncate_and_normalize(vecs: np.ndarray, dim: int) -> np.ndarray:
    """Slice leading `dim` components (Matryoshka truncation) and L2-normalize rows."""
    arr = np.asarray(vecs, dtype=np.float32)
    if dim <= 0:
        raise ValueError(f"dim must be positive, got {dim}")
    if arr.ndim == 1:
        if arr.shape[0] < dim:
            raise ValueError(f"Cannot truncate {arr.shape[0]}d vector to {dim}d")
        sliced = arr[:dim].astype(np.float32, copy=True)
        norm = float(np.linalg.norm(sliced))
        if norm > 0.0:
            sliced /= norm
        return sliced
    if arr.ndim != 2:
        raise ValueError(f"Expected 1D or 2D array, got shape {arr.shape}")
    if arr.shape[1] < dim:
        raise ValueError(f"Cannot truncate {arr.shape[1]}d vectors to {dim}d")
    sliced = np.ascontiguousarray(arr[:, :dim], dtype=np.float32)
    if sliced.shape[0] == 0:
        return sliced
    norms = np.linalg.norm(sliced, axis=1, keepdims=True)
    nonzero = norms[:, 0] > 0.0
    out = sliced.copy()
    out[nonzero] /= norms[nonzero]
    return out


def quantize_int8(vecs: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
    """Symmetric per-vector int8 quantization.

    Returns (scales, q) where:
      - scales: float32 array of shape (N,), scale[i] = max(abs(v[i])) / 127.0 (or 1.0 if 0)
      - q: int8 array of shape (N, D), clip(round(v[i, j] / scale[i]), -127, 127)
    """
    arr = np.asarray(vecs, dtype=np.float32)
    if arr.ndim != 2:
        raise ValueError(f"Expected 2D array for quantize_int8, got shape {arr.shape}")
    n, d = arr.shape
    if n == 0:
        return np.zeros((0,), dtype=np.float32), np.zeros((0, d), dtype=np.int8)
    max_abs = np.max(np.abs(arr), axis=1)
    scales = np.where(max_abs > 0.0, max_abs / 127.0, 1.0).astype(np.float32)
    q = np.clip(np.rint(arr / scales[:, None]), -127, 127).astype(np.int8)
    return scales, q


def dequantize_int8(scales: np.ndarray, q: np.ndarray) -> np.ndarray:
    """Reconstruct v[i, j] = q[i, j] * scale[i] and L2-normalize each row."""
    scales_arr = np.asarray(scales, dtype=np.float32)
    q_arr = np.asarray(q, dtype=np.int8)
    if q_arr.ndim != 2:
        raise ValueError(f"Expected 2D int8 array, got shape {q_arr.shape}")
    if scales_arr.shape != (q_arr.shape[0],):
        raise ValueError(
            f"Scale shape {scales_arr.shape} does not match vectors shape {q_arr.shape}"
        )
    if q_arr.shape[0] == 0:
        return np.zeros(q_arr.shape, dtype=np.float32)
    recon = q_arr.astype(np.float32) * scales_arr[:, None]
    norms = np.linalg.norm(recon, axis=1, keepdims=True)
    nonzero = norms[:, 0] > 0.0
    recon[nonzero] /= norms[nonzero]
    return recon


def to_float16_u16(vecs: np.ndarray) -> np.ndarray:
    """Convert float array to IEEE-754 binary16 bit patterns stored as uint16."""
    arr = np.asarray(vecs, dtype="<f2")
    return np.ascontiguousarray(arr).view("<u2")


def from_float16_u16(u16: np.ndarray) -> np.ndarray:
    """Convert IEEE-754 binary16 uint16 bit patterns back to float32."""
    arr = np.asarray(u16, dtype="<u2")
    return np.ascontiguousarray(arr).view("<f2").astype(np.float32)


def pack_vector_block(vecs: np.ndarray, dtype: str) -> bytes:
    """Pack a 2D vector matrix (N, D) into a 4-byte-aligned BDVB vector block."""
    if dtype not in DTYPE_TO_CODE:
        raise ValueError(f"Unsupported dtype {dtype!r}; expected one of {tuple(DTYPE_TO_CODE)}")
    arr = np.asarray(vecs, dtype=np.float32)
    if arr.ndim != 2:
        raise ValueError(f"Expected 2D array for pack_vector_block, got shape {arr.shape}")
    n, dim = arr.shape

    if dtype == "float32":
        raw = np.ascontiguousarray(arr, dtype="<f4").tobytes(order="C")
        return raw + (b"\x00" * _pad4_len(len(raw)))

    if dtype == "float16":
        u16 = to_float16_u16(arr)
        raw = np.ascontiguousarray(u16, dtype="<u2").tobytes(order="C")
        return raw + (b"\x00" * _pad4_len(len(raw)))

    # dtype == "int8"
    scales, q = quantize_int8(arr)
    scales_bytes = np.ascontiguousarray(scales, dtype="<f4").tobytes(order="C")
    q_bytes = np.ascontiguousarray(q, dtype=np.int8).tobytes(order="C")
    pad = _pad4_len(n * dim)
    return scales_bytes + q_bytes + (b"\x00" * pad)


def unpack_vector_block(
    buf: Union[bytes, bytearray, memoryview],
    offset: int,
    n: int,
    dim: int,
    dtype: str,
) -> Tuple[np.ndarray, int]:
    """Unpack a 4-byte-aligned BDVB vector block starting at `offset`.

    Returns (vectors_float32, next_offset).
    """
    if dtype not in DTYPE_TO_CODE:
        raise ValueError(f"Unsupported dtype {dtype!r}")
    if offset % 4 != 0:
        raise ValueError(f"Vector block offset {offset} is not 4-byte aligned")
    mv = memoryview(buf)

    if dtype == "float32":
        byte_len = n * dim * 4
        if offset + byte_len > len(mv):
            raise ValueError("Truncated float32 vector block")
        arr = np.frombuffer(mv[offset : offset + byte_len], dtype="<f4").reshape(n, dim).astype(
            np.float32, copy=True
        )
        next_offset = offset + byte_len + _pad4_len(byte_len)
        return arr, next_offset

    if dtype == "float16":
        byte_len = n * dim * 2
        pad = _pad4_len(byte_len)
        if offset + byte_len + pad > len(mv):
            raise ValueError("Truncated float16 vector block")
        u16 = np.frombuffer(mv[offset : offset + byte_len], dtype="<u2").reshape(n, dim)
        arr = from_float16_u16(u16)
        return arr, offset + byte_len + pad

    # dtype == "int8"
    scales_len = n * 4
    q_len = n * dim
    pad = _pad4_len(q_len)
    total_len = scales_len + q_len + pad
    if offset + total_len > len(mv):
        raise ValueError("Truncated int8 vector block")
    scales = np.frombuffer(mv[offset : offset + scales_len], dtype="<f4")
    q = np.frombuffer(mv[offset + scales_len : offset + scales_len + q_len], dtype=np.int8).reshape(
        n, dim
    )
    arr = dequantize_int8(scales, q)
    return arr, offset + total_len


def encode_bdvb(
    meta: Dict[str, Any],
    search_vectors: Optional[np.ndarray] = None,
    clustering_vectors: Optional[np.ndarray] = None,
    dim: int = 768,
    dtype: str = "float32",
) -> bytes:
    """Encode metadata and optional search/clustering matrices into BDVB v1 bytes."""
    if dtype not in DTYPE_TO_CODE:
        raise ValueError(f"Unsupported dtype {dtype!r}; expected one of {tuple(DTYPE_TO_CODE)}")
    if not (1 <= dim <= 65535):
        raise ValueError(f"dim must be in 1..65535, got {dim}")

    flags = 0
    num_docs: Optional[int] = None

    search_block = b""
    if search_vectors is not None:
        sv = truncate_and_normalize(np.asarray(search_vectors, dtype=np.float32), dim)
        num_docs = sv.shape[0]
        flags |= FLAG_SEARCH_VECTORS
        search_block = pack_vector_block(sv, dtype)

    clustering_block = b""
    if clustering_vectors is not None:
        cv = truncate_and_normalize(np.asarray(clustering_vectors, dtype=np.float32), dim)
        if num_docs is not None and cv.shape[0] != num_docs:
            raise ValueError(
                f"Mismatched num_docs between search ({num_docs}) and clustering ({cv.shape[0]})"
            )
        num_docs = cv.shape[0]
        flags |= FLAG_CLUSTERING_VECTORS
        clustering_block = pack_vector_block(cv, dtype)

    if num_docs is None:
        num_docs = len(meta.get("docs", []))

    meta_bytes = json.dumps(meta, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    meta_pad = _pad4_len(HEADER_SIZE + len(meta_bytes))
    header = HEADER_STRUCT.pack(
        MAGIC,
        VERSION,
        flags,
        num_docs,
        dim,
        DTYPE_TO_CODE[dtype],
        0,
        len(meta_bytes),
    )

    return b"".join(
        [
            header,
            meta_bytes,
            b"\x00" * meta_pad,
            search_block,
            clustering_block,
        ]
    )


def decode_bdvb(payload: Union[bytes, bytearray, memoryview]) -> Dict[str, Any]:
    """Decode an uncompressed BDVB v1 payload into header, meta, and float32 matrices."""
    mv = memoryview(payload)
    if len(mv) < HEADER_SIZE:
        raise ValueError(f"Payload too short for BDVB header ({len(mv)} < {HEADER_SIZE})")

    magic, version, flags, num_docs, dim, dtype_code, reserved, meta_json_len = (
        HEADER_STRUCT.unpack_from(mv, 0)
    )
    if magic != MAGIC:
        raise ValueError(f"Invalid BDVB magic: {bytes(magic)!r}")
    if version != VERSION:
        raise ValueError(f"Unsupported BDVB version: {version}")
    if reserved != 0:
        raise ValueError(f"Non-zero reserved byte: {reserved}")
    if dtype_code not in CODE_TO_DTYPE:
        raise ValueError(f"Unknown dtype_code: {dtype_code}")
    dtype = CODE_TO_DTYPE[dtype_code]

    meta_end = HEADER_SIZE + meta_json_len
    meta_pad = _pad4_len(meta_end)
    offset = meta_end + meta_pad
    if offset > len(mv):
        raise ValueError("Truncated BDVB metadata section")

    meta_raw = bytes(mv[HEADER_SIZE:meta_end]).decode("utf-8")
    meta = json.loads(meta_raw)

    search_vectors: Optional[np.ndarray] = None
    if flags & FLAG_SEARCH_VECTORS:
        search_vectors, offset = unpack_vector_block(mv, offset, num_docs, dim, dtype)

    clustering_vectors: Optional[np.ndarray] = None
    if flags & FLAG_CLUSTERING_VECTORS:
        clustering_vectors, offset = unpack_vector_block(mv, offset, num_docs, dim, dtype)

    if offset != len(mv):
        raise ValueError(f"Unexpected trailing bytes in BDVB payload: {len(mv) - offset}")

    return {
        "header": {
            "version": version,
            "flags": flags,
            "num_docs": num_docs,
            "dim": dim,
            "dtype_code": dtype_code,
            "dtype": dtype,
        },
        "meta": meta,
        "search_vectors": search_vectors,
        "clustering_vectors": clustering_vectors,
        "raw_bytes": len(mv),
    }


def compress_bytes(data: bytes, algo: str) -> bytes:
    """Compress raw bytes with one of: raw, gzip, zlib, brotli, zstd, lzma."""
    if algo == "raw":
        return bytes(data)
    if algo == "gzip":
        return gzip.compress(data, compresslevel=9, mtime=0)
    if algo == "zlib":
        return zlib.compress(data, level=9)
    if algo == "brotli":
        return brotli.compress(data, quality=11)
    if algo == "zstd":
        return zstandard.ZstdCompressor(level=19).compress(data)
    if algo == "lzma":
        return lzma.compress(data, preset=6)
    raise ValueError(
        f"Unsupported compression algorithm {algo!r}; expected raw/gzip/zlib/brotli/zstd/lzma"
    )


def write_bdvb_gz(
    path: Union[str, Path],
    meta: Dict[str, Any],
    search_vectors: Optional[np.ndarray] = None,
    clustering_vectors: Optional[np.ndarray] = None,
    dim: int = 768,
    dtype: str = "float32",
) -> Tuple[int, int]:
    """Encode BDVB v1 payload and write deterministic gzip level-9 (mtime=0) file.

    Returns (gzip_bytes, raw_bytes).
    """
    payload = encode_bdvb(
        meta=meta,
        search_vectors=search_vectors,
        clustering_vectors=clustering_vectors,
        dim=dim,
        dtype=dtype,
    )
    gz_bytes = compress_bytes(payload, "gzip")
    out_path = Path(path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(gz_bytes)
    return len(gz_bytes), len(payload)


def read_bdvb_gz(path: Union[str, Path]) -> Dict[str, Any]:
    """Read a .bin.gz (or raw .bin) BDVB file and decode its payload."""
    raw = Path(path).read_bytes()
    if raw[:2] == b"\x1f\x8b":
        payload = gzip.decompress(raw)
        was_gzipped = True
    else:
        payload = raw
        was_gzipped = False
    decoded = decode_bdvb(payload)
    decoded["compressed_bytes"] = len(raw)
    decoded["was_gzipped"] = was_gzipped
    return decoded
