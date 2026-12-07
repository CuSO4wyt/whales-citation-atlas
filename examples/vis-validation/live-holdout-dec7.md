# Six additional live questions on IEEE VIS

Each question was submitted through the local web interface to DeepSeek Flash on December 7, 2026. Five produced a published response. All five answerable questions returned correct counts, including the network whose chart was rejected. The sixth correctly identified missing data. The saved runs below reopen on the machine used for testing.

## 1. Uncited papers by track

> 三个 VIS 方向里，哪个方向的论文最常没有被本合集内的其他论文引用？按方向画出未被引论文占比，点一下能看到方向、未被引篇数、论文总数和百分比。

SciVis had the highest share, 92/249 (36.95%). VAST had 102/393 and InfoVis had 91/361. All three bars returned the right paper counts. The detail panel displayed the fraction 0.3695 for SciVis although the question requested a percentage. [Open run](http://127.0.0.1:8765/?collection=vis&thread=holdout-vis-dec7b-share&run=3d837574406a4d41).

## 2. A follow-up with two different date windows

> 为了给较早的论文留出被引时间，把刚才的比较限定为 2013 至 2016 年发表的论文。引用它们的论文仍然可以来自整个合集。保持三个方向和原来的指标。

The query limited the target papers to 2013–2016 and preserved citations from the entire collection. SciVis had 33/137 (24.09%), VAST 13/181 and InfoVis 10/158. All three selections returned the correct group. The panel again displayed a decimal fraction. [Open run](http://127.0.0.1:8765/?collection=vis&thread=holdout-vis-dec7b-share&run=e0c41c3e532c4942).

## 3. Award share with distinct papers

> 哪些方向获奖论文占比最高？按 InfoVis、SciVis、VAST 比较。有任何奖项标记就算获奖，一篇论文有两个标记也只算一次。画一张图，点击一个方向能看到获奖篇数、论文总数和百分比。

SciVis led by share (25/249, 10.04%). InfoVis led by count (30/361), followed by VAST (27/393) and SciVis (25/249). The paper tagged BP;TT counted once. Counts and percentage readouts matched on both screen widths. [Open run](http://127.0.0.1:8765/?collection=vis&thread=holdout-vis-dec7b-awards&run=19b0bb2aad4f415a).

## 4. A directed network of conference years

> 把 2013 到 2020 年的会议年份画成节点。两年之间有多少次合集内引用？画成有向网络，从引用方年份指向被引方年份，线宽表示次数。略去同年引用，点击一条线看两个年份和引用次数。

The query returned all eight years and all 28 directed year pairs with 3,885 cross-year citations. Preview rejected the chart. In a separate browser replay of its final saved draft, a denser search along the actual strokes found a working pointer location for all 28 edges at both 390 and 900 px. The normal verifier sampled five positions along each path. Clicking Retry chart reused the data and made one more model call. The new chart also failed validation. In that draft the denser probe could select only seven of the 28 edges at either width. [Open run](http://127.0.0.1:8765/?collection=vis&thread=holdout-vis-dec7b-network&run=9762b82339264b15). [Open chart retry](http://127.0.0.1:8765/?collection=vis&thread=holdout-vis-dec7b-network&run=e10e6b449fe945a6).

## 5. Radial hierarchical edge bundling

> 把 2013 至 2020 年画成径向分层边捆绑图，年份按 2013–14、2015–16、2017–18、2019–20 四组排列。每条线从引用论文的年份连到被引论文的年份，保留所有非同年且有引用的年份组合。点线看双方年份和合集内引用次数。

Submitted independently because the preceding network had no published view to revise. The 28 rows and four year groups matched the CSVs. The chart was published. In the full workspace, the standard pointer checks matched the expected readout on 27/28 edges at 1,200 px and 26/28 at 390 px. A denser pointer probe in the isolated preview could select all 28 at both tested widths. The layout fell short of the request. It drew each curve using only its two endpoints and their radii. The requested group hierarchy did not determine the edge routes. [Open run](http://127.0.0.1:8765/?collection=vis&thread=holdout-vis-dec7b-bundle&run=1ca7ed223d584eda).

## 6. A question the collection cannot answer

> 这批论文从投稿到录用平均等了多少天？按三个 VIS 方向比较。如果缺少计算所需的日期，请告诉我缺哪些，不用猜。

The result identified the missing submission and acceptance dates and gave no estimate of review duration. Its contextual track counts (361, 249 and 393) and year ranges matched the collection. All three supporting entries were selectable at both widths. [Open run](http://127.0.0.1:8765/?collection=vis&thread=holdout-vis-dec7b-missing&run=8199e54ffec74be5).

## Verification and usage

Counts were recomputed directly from the pinned paper and citation CSVs, independent of the generated SQL. Real pointer selections in the workspace were checked at viewport widths of 390 and 1,200 px. For the two network questions, saved drafts were also reopened in the isolated preview to distinguish unreachable links from links missed by the standard check. Those diagnostic replays used zero model calls.

The six questions used 25 API calls. One manual chart retry brought the total to 26. DeepSeek reported 22,400 prompt-cache hit tokens out of 52,015 input tokens (43.1%). The application recorded zero local completion-cache hits. These counts include the built-in repair attempts.

## Network routing recheck

With the shared edge geometry and updated pointer checks, the original unpublished year network passed the two-width preview on its saved draft. The retry that crowded links at the chart centre still failed. The earlier radial chart that omitted group routing failed the new bundle check.

A new question restricted the graph to citations recorded by both OpenAlex and VisPubData. Its 28 directed year pairs account for 3,838 cross-year citations. The follow-up bundled these exact rows by consecutive two-year groups. Both final drafts were published by replaying the saved work with zero additional API calls after the runtime fixes. In the workspace, all 28 connections on each diagram returned the correct citing year, cited year and count at 390 and 1,200 px. [Ordinary network](http://127.0.0.1:8765/?collection=vis&thread=network-routing-verified-dec7-verify&run=037289e837f04980) · [Hierarchical bundle](http://127.0.0.1:8765/?collection=vis&thread=network-routing-verified-dec7-verify&run=c527b026018d4077)

A separate live question on cross-track citations originating in 2018–2020 returned six directed connections (674 citations). It published after one automatic drawing repair. VAST cited InfoVis 351 times and InfoVis cited VAST 192 times. All six counts matched an independent calculation from the citation and paper CSVs. [Directed track network](http://127.0.0.1:8765/?collection=vis&thread=network-routing-live-dec7-cross&run=574f914174f842a3)
