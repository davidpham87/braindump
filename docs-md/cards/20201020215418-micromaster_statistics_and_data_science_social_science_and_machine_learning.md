---
title: "Micromaster Statistics and Data Science: Social Science and Machine Learning"
date: 2020-10-20
aliases:
  - micromaster-statistics-and-data-science-social-science-and-machine-learning
tags:
  - micromaster_statistics_and_data_science_social_science_and_machine_learning
  - msds
  - edx
  - machine_learning
id: 4d2bd4c5-4c14-4a8a-b113-c5c5c96d7495
---

### Multiple Linear Regression with constraints

If $X\in \mathbb{R}^{n\times k}$,
$\beta \in \mathbb{R}^{k+1}$, $X\beta$ is the regression. We want to test

$$
\begin{aligned}
H_0: R\beta & = c \\
H_1: R\beta & \neq c,
\end{aligned}
$$

where $R \in \mathbb{R}^{r\times (k+1)}$. Estimate the unrestricted model,
impose the restrictions of the null and estitmate the model, compare the
goodness-of-fit of the models.

$$
\begin{aligned}
T = \frac{SSR_R - SSR_U}{r} \frac{n-(k+1)}{SSR_U} \sim F_{r, n-(k+1)},
\end{aligned}
$$

where the $F_{r, n-(k+1}$ is the distribution of two $\chi^2$ distribution with
degree of freedom $r$ and $n-(k+1)$.

### Mixture model

The mixture model takes $\theta = \vec p$, $\sum_k p_k = 1$, with $k$ pairs of
$(\mu_k, \sigma^2_k)$ for the gaussian. Given a sample of $x_1, \dots, x_n$

$$
\begin{aligned}
p(j \vert i) = \frac{p_j\; \mathcal{N}_{\mu_j, \sigma^2_j}(x_i)}{\sum_{k=1}^K p_k\; \mathcal{N}_{\mu_k, \sigma^2_k}(x_i)}
\end{aligned}
$$

The formulas for the M-steps are

$$
\begin{aligned}
\hat n_j & = \sum_{i=1}^N p(j \vert i) \\
& = \sum_{i=1}^N \frac{p_j \mathcal{N}_{\mu_j \sigma^2_j}(x_i)}{\sum_{k=1}^K p_k \mathcal{N}_{\mu_k, \sigma^2_k}(x_i)} \\
\hat p_j & = \frac{\hat n_j}{n} \\
\hat\mu_j & = \frac{1}{\hat n_j}\sum_{i=1}^n p(j \vert i) x_i \\
\hat\sigma^2_j & = \frac{1}{\hat n_j} \sum_{i=1}^5 p(j \vert i) (x_i - \mu_i)^2
\end{aligned}
$$

### dplyr

This is quick dplyr intro.

```r
library(dplyr)

starwars %>%
  filter(species == "Droid")

starwars %>%
  select(name, ends_with("color"))

starwars %>%
  mutate(name, bmi=mass/((height/100)^2)) %>%
  select(name:mass, bmi)

starwars %>%  arrange(desc(mass))

starwars %>%
  group_by(species) %>%
  summarise(n=n(), mass=mean(mass, na.rm=TRUE)) %>%
  filter(n > 1, mass > 50)
```

## See also (generated)

- [APO for Policies Classifier with Decision Models](../decks/apo_policies_decision_models.md)
- [Index](../decks/index.md) *(similarity: 0.83)*
- [Micromaster Statistics and Data Science](20201012113409-micromaster_statistics_and_data_science.md) *(similar: 0.89)*
- [Statistical Traps](20220427105143-statistical_traps.md) *(similar: 0.84)*
- [ETHZ](20200430153912-ethz.md) *(similar: 0.83)*
- [R CRAN](r_cran.md) *(similar: 0.82)*
