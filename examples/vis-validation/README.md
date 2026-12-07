# IEEE VIS run records

The three-step walkthrough and independent author question were submitted through the same HTTP endpoint used by the web interface. The agent queries ran against the full local VIS collection. The original model and preview events, SQL, returned rows and usage are recorded in each run file.

| View | Origin and verification |
| --- | --- |
| [Annual counts](../runs/1c6db5b4e3c243c8.json) | The model generated the chart successfully on a chart-only retry. All 24 track/year totals match an independent count of the paper CSV. |
| [Force layout](../runs/vis-reviewed-force.json) | DeepSeek identified the top three InfoVis papers and generated 71 node rows and 75 directed edges. Local review corrected the duplicated selection readout, highlighted incident links and aligned the browser test with the selected paper. |
| [Hierarchical layout](../runs/vis-reviewed-bundle.json) | The coordinator reused exactly the same two network tables and ranking. Local review routed every curve from the source leaf through the track ancestors to the target leaf, aligned the track arcs and verified the selected degree. |
| [Author question](../runs/vis-authors.json) | A separate session joined authorships to papers, filtered to authors publishing in every track and ranked them by distinct papers. Local review marked the first interactive bar for automatic verification. All five ranks and counts match an independent byline count. |

The six JSON files in this directory are original attempts that failed preview. Their IDs are preserved in the reviewed records. The default examples contain the versions checked in Chromium. Replaying the charts tested each of the 71 nodes in both network layouts against its observed degree, every edge in the radial layout, the selected author's count and all four views at a 390-pixel viewport. Opening a saved run executes no model calls.

[Six additional questions, including two follow-ups and an automatic cache replay](additional-questions.md)
