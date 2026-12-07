# Held-out question

The evaluator selected this question after the runtime was frozen at `d07939a9a00127bb265512b2a7bbba8ec3ce26c9` and submitted it through the web form in a new session. The run uses the frozen snapshot. The evaluator supplied no SQL or chart source.

> Among topics with at least three seed papers, what percentage of their papers cite at least one retained context work? Count each citing paper once. Include zero-coverage topics, sort from highest to lowest, and let me select a topic to see its numerator and denominator.

The first Claude run (`0c6cae3457bf44d6`) produced the correct table, then its view call reached the 180-second timeout. Repeating the same question in the Codex-backed session produced an interactive view. [Run eff69725c8164679](runs/eff69725c8164679.json) stores the question, generated SQL, all four output rows, chart source and tool events.

## Verification

An independent calculation read the two source CSVs, collected the distinct seed IDs citing any context paper, and intersected that set with the seed IDs in each eligible topic. Both runs returned the same four counts in the expected order. Percentages below are rounded to two decimal places.

| Topic | Citing papers / seed papers | Expected | Returned |
|---|---:|---:|---:|
| Hand Gesture Recognition Systems | 20 / 28 | 71.43% | 71.43% |
| Interactive and Immersive Displays | 7 / 17 | 41.18% | 41.18% |
| Gaze Tracking and Assistive Technology | 1 / 5 | 20.00% | 20.00% |
| Virtual Reality Applications and Impacts | 0 / 6 | 0.00% | 0.00% |

In Chrome, clicking **Gaze Tracking and Assistive Technology** displayed **1 of 5**. Focusing **Virtual Reality Applications and Impacts** and pressing Enter displayed **0 of 6**. The Data tab contained four rows. [Browser screenshot](../evidence/holdout-selection.png).
