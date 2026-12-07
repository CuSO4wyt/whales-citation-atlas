# Reading the same citations two ways

Start with [the force-directed result](runs/3332a6da6fac40ff.json), then open [the grouped result](runs/4a05360fafc64256.json) in **Saved examples**. Both runs use the exact same two SQL result tables. The grouped run records the force run as its parent and its data source. The views were written by separate live model calls.

| Reading task | What to do |
| --- | --- |
| Which seed papers share a reference? | In the force layout, select *Device-free gesture tracking using acoustic signals*. Its 13 incoming seed-paper citations stand out, and the inspector shows its title and topic. |
| Which citations cross topics? | In the radial layout, the outer color bands separate three research topics. Select *QGesture* in the gesture-recognition band. It has four outgoing and zero incoming edges in this subset. Its dashed links include *FingerIO* in the interactive-displays group. Selecting *FingerIO* highlights its 11 incoming and zero outgoing edges. |

Cross-topic arcs are identifiable by their endpoints in two colored groups. The force layout places papers according to their shared links. This comparison describes what the views expose, without estimating a measured speed advantage.

`python3 examples/check-network.py` checks both layouts against the original snapshot. It ranks shared references, rebuilds all directed edges to the top four, checks the topic label of every endpoint, and compares the unchanged result tables. The two layouts each contain **22 papers and 45 citations**, with **21 cross-topic citations**.

The earlier attempt at a larger generated renderer exceeded its time limit. Its previous result remained available. The published radial run reused both result tables and passed Chromium rendering and node-selection checks.
