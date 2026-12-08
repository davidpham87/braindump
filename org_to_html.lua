-- Pandoc Lua filter for converting Org-roam links and TODO markers to
-- Obsidian- and MkDocs-compatible Markdown.
-- Optional: set ORG_ID_MAP=/path/to/id_map.tsv ("<uuid>\t<relative/path.md>")
-- to resolve Org-roam v2 id: links when converting with Pandoc.

local id_map = {}

local function load_id_map()
   local map_path = os.getenv("ORG_ID_MAP")
   if not map_path or map_path == "" then
      return
   end
   local f = io.open(map_path, "r")
   if not f then
      return
   end
   for line in f:lines() do
      local id, target = line:match("^([^\t]+)\t(.+)$")
      if id and target then
         id_map[id] = target
      end
   end
   f:close()
end

load_id_map()

function Link(el)
   local target = el.target
   if not target or target == "" then
      return el
   end

   -- Leave external URLs and in-page anchors untouched
   if target:find("^https?://") or target:find("^mailto:") or target:find("^#") then
      return el
   end

   -- Resolve Org-roam v2 id:<uuid> links when a map is provided
   local uid = target:match("^id:(.+)$")
   if uid then
      if id_map[uid] then
         el.target = id_map[uid]
      end
      return el
   end

   -- Strip optional Org file: prefix
   target = target:gsub("^file:", "")

   -- Convert trailing .org (or .org#anchor) to .md without mangling ../ paths
   target = target:gsub("%.org(#.*)$", ".md%1")
   target = target:gsub("%.org$", ".md")

   el.target = target
   return el
end

-- Strip Pandoc's <span class="todo TODO"> HTML wrapper for clean Obsidian Markdown
function Span(el)
   for _, cls in ipairs(el.classes) do
      if cls == "todo" or cls == "done" then
         return el.content
      end
   end
   return el
end
