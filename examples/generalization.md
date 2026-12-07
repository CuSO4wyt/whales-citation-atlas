# Citation concentration in a new session

After the workspace and model runtime were frozen at `3e5afbc`, an evaluator submitted this question in a fresh session with no prior result.

> How concentrated are citations among the seed papers? Draw a Lorenz curve with the equality line, including uncited papers. Selecting a point should show the cumulative shares of papers and citations.

The coordinator, analyst and view author each made a Codex model call. The analyst returned the curve, the equality line and a summary table. The view author generated an interactive D3 chart that passed the Chromium preview. The run completed on December 7, 2026, at 07:11 UTC. Open **Citation concentration among seed papers** in **Saved examples** to inspect its SQL, data, source and run activity. [Original run](runs/3cdb1cec347a40e4.json)

An independent calculation sorted the 58 seed rows by OpenAlex citation count and work ID. It recovered all 59 curve points, including the origin, both equality-line endpoints and the total of 1,655 citations. All three uncited papers appear at the left of the curve. Rebuild the check with `python3 examples/check-concentration.py`. [Snapshot](../data/works.csv) · [Verification code](check-concentration.py)

Clicking point 3 showed that the first 5.2% of papers received 0.0% of citations. At point 29, the least-cited half of the collection accounted for 109 citations, or 6.6%. The readout identified the boundary paper as *AirTyping: a mid-air typing scheme based on leap motion*. [Selected midpoint](../evidence/lorenz-selection.png)
