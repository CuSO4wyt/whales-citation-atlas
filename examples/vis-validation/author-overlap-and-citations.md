# Author overlap, author cohorts, and outgoing citations

Six live browser submissions on December 7, 2026, used the IEEE VIS collection and DeepSeek. Questions 1, 3 and 5 started separate conversations. Questions 2, 4 and 6 followed up in those conversations. Each outcome below is for the first submission of that question.

| # | Question | Result checked against the source CSVs |
|---|---|---|
| 1 | Draw an undirected network of the three VIS tracks. Count each author in every pair of tracks in which they published, matching authors by name. Show the tracks and count when an edge is clicked. | InfoVis–SciVis 66, InfoVis–VAST 225, SciVis–VAST 95. All three edges showed the correct pair and count. |
| 2 | Keep the same tracks and years. Switch to three bars and count only authors who published in exactly two tracks. | In the same pair order, the counts were 25, 184 and 54. Each pair lost the same 41 authors who published in all three tracks. |
| 3 | For 2018–2020, draw grouped bars for authors appearing in the collection for the first time and authors who had appeared before. Count an author once per year. | First appearance / returning counts were 224 / 272 in 2018, 306 / 241 in 2019 and 346 / 302 in 2020. Each bar displayed its year, category and count. |
| 4 | Keep those years. Count only authors publishing in SciVis that year. Use all tracks to decide if an author had appeared before. | The counts were 52 / 78, 68 / 54 and 56 / 84. The follow-up preserved the collection-wide history while narrowing the authors counted. |
| 5 | Draw the direct outgoing citations of *Visual Parameter Space Analysis: A Conceptual Framework* as a radial edge bundle grouped by VIS track. Show both full paper titles when an edge is clicked. | All eight edges matched citations in the collection. Three targets belonged to InfoVis, three to SciVis and two to VAST. Every curve selected the right citation, but its detail panel omitted the citing paper's full title. **Partial.** |
| 6 | Keep those eight citations and track groups. Show both “引用论文” and “被引用论文” with their full titles in the edge details. | The follow-up reused the earlier data. Each of the eight edges now showed both full titles, and the nine papers and three track groups were preserved. |

## Verification

The reference counts were computed independently from the works, authorships and citations CSVs. Track-pair counts used each name's set of tracks. Prior appearance used the earliest year for each name across the full collection, including for the SciVis follow-up. Outgoing citations were matched by source and target identifiers, then both titles were looked up in the works table.

At 390 and 1200 px viewport widths, every selectable bar and edge was exercised. Across the six submissions, this covered 68 mark/viewport combinations. The displayed selection matched its data row in every case. Checking the requested fields separately exposed the missing source title in question 5. Before and after the corrective follow-up, three same-track curves followed the InfoVis branch and five crossed through the root to another track.

The initial five questions fully met four requests. The sixth tested recovery from the one partial result. All six submissions together used 17 DeepSeek calls, with provider cache hits on 9,600 of 31,273 input tokens. The browser checks used the saved results.

| Question | Local run ID |
|---|---|
| 1 | 88c4cf4c0701483c |
| 2 | 7c72c7253de94f17 |
| 3 | 0c5efcbc25e04343 |
| 4 | 5c37c1b5607f4787 |
| 5 | 1974abcd882a42d9 |
| 6 | 121ddd1335c44e27 |
