# Held-out metadata question on the December 7 runtime at 06:14 UTC

After commit `754d9745afe6e9482971039ff19db53caa2d5eb0` was frozen, an evaluator opened a fresh web session, `final-check`, and submitted a question about paper titles.

> How common are titles containing a colon among the seed papers? Compare titles with and without a literal colon. When I select either group, show its count and percentage of all seed papers.

An independent scan of `data/works.csv` filtered to the 58 seed papers and counted titles containing the literal ASCII colon. Exactly 29 titles contained a colon and 29 did not. The [saved run](runs/64ff7bf506544200.json) returned both counts and 50.0% for each group.

In Chrome, selecting **No colon** moved the selection from **Contains colon** to **No colon** and displayed **29 of 58 seed papers (50.0%)**. The saved result also reopened in the revised workspace, where selecting the same group produced the same count. [Selection in the revised workspace](../evidence/final-holdout-selection.png)
