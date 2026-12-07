# Live DeepSeek results

Three of four full Citation Atlas runs produced interactive charts. The network run completed its SQL queries, then exhausted the model’s output limit on three consecutive attempts to generate a view. Two subsequent calls reused its tables to test the View agent in isolation. All six original records are linked below.

| Record | Model calls | Results checked against the snapshot and in Chromium |
| --- | ---: | --- |
| [Annual publication counts](../runs/8cd39422f8bc4cd5.json) | 4 | The six counts from 2018 to 2023 were 9, 9, 9, 5, 14 and 12, totaling 58 seed papers. Hover and selection showed the corresponding counts. The View agent recovered from one truncated response. |
| [Median citations follow-up](../runs/4646d2afe76040c8.json) | 3 | The same session issued fresh SQL. All six counts and medians matched an independent calculation from the CSV. Selecting 2022 showed 14 papers and a median of 3.5 citations, the average of 3 and 4. Both annual views reopened by permalink and exposed their data, SQL and source. At a 390-pixel viewport the chart labels were small. |
| [Topic breadth, asked in Chinese](../runs/f124bae9a793485e.json) | 3 | The query retained all 58 seeds and counted distinct topics among each seed’s cited non-seed works in the retained network. On desktop and at 390 pixels, clicking the zero-topic group showed 30 of 58 papers. Keyboard selection of two topics showed 7 of 58. |
| [Original directed network](raw/0194cd8361a24379.json) | 5 | SQL returned the four most-cited non-seed references by distinct seed citers, 18 citing seeds and 45 unique directed edges. The record ends in failure with no chart source. |
| [Force view recovery](raw/view-only-force.json) | 1 | A D3 force simulation rendered the original 22 nodes and 45 edges. Selecting the top reference highlighted its 13 connections, but the details panel reported zero incoming seeds because it read the outgoing list. |
| [Radial view recovery](raw/view-only-bundle.json) | 1 | The layout reused the force source and the same rows. Selecting the same reference showed 13 citations, including one cross-topic citation. The layout grouped nodes by topic, but all curves used the same center point and skipped the topic hierarchy. |

## Provider usage

The four full-run event logs record 15 calls before token reporting was enabled. Only the two subsequent View calls captured provider usage. The counts below cover those two requests. Total cost for all 17 calls is unknown.

| View call | Input tokens | Cached input | Uncached input | Output tokens |
| --- | ---: | ---: | ---: | ---: |
| Force | 5,026 | 0 | 5,026 | 2,789 |
| Radial | 9,692 | 256 | 9,436 | 3,528 |

## Locally reviewed network examples

Two separately saved examples contain local edits to the generated views. In Chromium, the reviewed force view listed all 13 seeds that cited the selected reference. All 45 edge paths in the reviewed bundle followed the topic hierarchy. Selecting QGesture highlighted its two cross-topic citations among its four connections. The raw recovery files above preserve the DeepSeek output before those edits. [Reviewed force example](../runs/ds-reviewed-force.json) · [Reviewed hierarchical bundle](../runs/ds-reviewed-bundle.json)

The captures show the selected papers in each reviewed view. The verification record lists the highlighted citations and example routes through the hierarchy. [Force selection](reviewed-force.png) · [Bundle selection](reviewed-bundle.png) · [Browser verification](network-verification.json)

To repeat the interaction and geometry checks locally after building the web app, run `node examples/check-network-views.mjs` from the repository root. It selects all 22 nodes in each saved layout and checks the visible neighbor lists against the directed citations. It recovers the hierarchy waypoints from each of the 45 rendered SVG paths. The same check also clicks the Chinese topic chart and compares its count with the saved SQL result. These checks use local files and Chromium.

## Retrying the failed chart

A [subsequent API test](raw/02a52db04a0a4d05.json) submitted the original failed network through **Retry chart**. Atlas reused the same SQL and all 45 citations. The only model call was to the View agent (4,359 input tokens and 2,464 output tokens). Chrome selected the most-cited reference. The generated check targeted the entire details panel, which contained several numbers. Atlas withheld publication because the specified readout could not be verified against the expected count of 13.

Newly generated views now mark one control and the exact value or list being checked. The browser checks those marks directly. In a local replay through the retry endpoint, Chromium checked the 13 individual titles against the original edge rows and the run was published. Repeating the retry used the cached view and made zero model requests. The one additional DeepSeek call above used the earlier selector-based check.
