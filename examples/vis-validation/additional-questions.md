# Six additional questions on the IEEE VIS collection

Submitted through the question box to DeepSeek. Three of the six questions produced a published interactive view. All six produced query results that matched an independent count from the paper, byline and citation CSVs. The first three questions below form one conversation. Links reopen the runs on the machine used for these tests.

**1.** 这份数据覆盖 2019、2020 和 2021 年吗？请按年列出论文数量。超出收录范围的年份标为“未收录”，和确实收录但数量为零的情况区分开。

Published. The chart shows 129 papers in 2019, 157 in 2020 and labels 2021 outside the collection. The data table stores 0 with the explicit status 未收录 for 2021. [Open run](http://127.0.0.1:8765/?thread=qa-vis-coverage-dec7&run=87b10857554a42c1)

**2.** 只看刚才收录的那两年，按 InfoVis、SciVis 和 VAST 分开，比较每个方向的论文篇数。点一个分组能看到它的篇数。

Published. The follow-up resolved “those two years” as 2019 and 2020 and ran a new query. Counts for those years were 53 and 64 for InfoVis, 25 and 32 for SciVis, and 51 and 61 for VAST. [Open run](http://127.0.0.1:8765/?thread=qa-vis-coverage-dec7&run=2651dd180bdd453b)

**3.** 沿用刚才那六个数，换成热力图，行是方向，列是年份。点击格子查看篇数。

Published. The heatmap reused the six rows from the preceding answer and passed the selection check. [Open run](http://127.0.0.1:8765/?thread=qa-vis-coverage-dec7&run=439904222729468a)

**4.** 2013 到 2020 年，每年有多少篇 VIS 论文由至少五位作者署名？画出各年的篇数，点一个年份能看见具体数字。

Data available. All eight annual counts matched the source. The chart marked both year and count as its verification value, so the check received “2016, 55” when it expected 55. A chart-only retry also failed. [Open run](http://127.0.0.1:8765/?thread=qa-vis-teams-dec7&run=8558eb15e0cd4382)

**5.** 2013 到 2020 年，各年有至少五位作者的论文占多大比例？给出每年的百分比、符合条件的论文数和当年的论文总数。

Data available. All eight numerators, denominators and percentages matched. The click intended to verify the 2020 count of 89 returned the 2013 values 40, 101 and 39.6. The chart failed verification. This was a standalone question. [Open run](http://127.0.0.1:8765/?thread=qa-vis-pct-dec7&run=a9d61f8dba954664)

**6.** Draw a directed network between InfoVis, SciVis and VAST. Use only citations between different tracks in this collection. Let me select a link to see its source, target and citation count.

Data available. All six directed counts matched. Of the 1,089 cross-track citations, 551 went from VAST to InfoVis and 275 in the reverse direction. The browser could not select the marked link in the generated SVG. A chart-only retry also failed. [Open run](http://127.0.0.1:8765/?thread=qa-vis-links-dec7&run=30c84ed2f7d14455)

## Automatic cache replay

The first question used three DeepSeek calls in an empty conversation. Submitting the identical question in a different empty conversation with the same collection and model produced three local cache hits and zero API calls. The query and browser verification ran again. The rows and chart source matched the original. [Open repeat](http://127.0.0.1:8765/?thread=qa-vis-coverage-dec7-repeat&run=a64406f672ab4bd5)

The six questions, two chart-only retries and one cache replay used 27 API calls in total.

## Recheck after changing chart selection

The three failing questions were redrawn with the same SQL rows. Each generated view now registers its marks with a shared selection handler. The handler reads the selected row by key and shows its named fields. All eight years in each author chart and all six directions in the citation network passed browser checks at widths of 390 and 1,200 pixels.

| Question | Result on the final runtime |
| --- | --- |
| Annual count of papers with at least five authors | [Run record](row-selection/team-counts.json). Selecting 2016 shows 55 papers. |
| Annual share of papers with at least five authors | [Run record](row-selection/team-shares.json). Selecting 2020 shows 89 qualifying papers out of 157 (56.69%). |
| Directed citations between tracks | [Run record](row-selection/track-links.json). Selecting VAST to InfoVis shows 551. Selecting the reverse direction shows 275. |

Each of the three final chart drafts came from one view call on saved data. The network passed immediately. The first runtime cleared the chart wrapper when displaying details in the two author charts. After the shared handler was fixed to own a separate detail area, both unchanged drafts passed on local replay with zero further model calls. Earlier development attempts also used the model. These are recovery results on known failures; the original six-question results above report the first run.
