# IEEE VIS research papers

The collection includes every InfoVis, SciVis and VAST research paper (types C and J) in the 2013–2020 conference years in the pinned VisPubData export. There are 1,003 papers and all 1,003 matched an OpenAlex work by DOI. Conference year comes from VisPubData. It can differ from the journal publication year.

| Table | Contents |
| --- | --- |
| works | One row per paper. The lowercase DOI is its ID. Track, title, conference year, paper type, free-text keywords and award come from VisPubData. OpenAlex supplies the work ID, global citation count and primary topic hierarchy. |
| authorships | One row per byline position. Author names use the DBLP-deduplicated names supplied by VisPubData. |
| citations | One directed link per citing/cited DOI pair within this collection. The source column identifies VisPubData, OpenAlex or Both. |

The union has 3,942 links. Both datasets report 3,891 of them. OpenAlex contributes 30 more and VisPubData contributes 21 more. Self-links and citations with an endpoint outside the collection are excluded. Use incoming links for within-collection rankings and the OpenAlex count for worldwide citations. Empty optional fields indicate missing metadata.

To rebuild from the pinned VisPubData file and current OpenAlex records, run `python3 scripts/build_vis_snapshot.py --cache /tmp/vis-input --output /tmp/vis-snapshot`. Reusing the input cache avoids repeating completed DOI queries. OpenAlex metadata can change between downloads.

VisPubData is by Petra Isenberg et al., *vispubdata.org: A Metadata Collection About IEEE Visualization (VIS) Publications*, IEEE TVCG 23(9), 2017. Its curated metadata is distributed under CC BY-NC 4.0 and the DBLP author names under CC0. This extract selects research records, normalizes DOI case and adds OpenAlex metadata and internal links. [Paper](https://doi.org/10.1109/TVCG.2016.2615308) · [VisPubData field definitions](https://www.vispubdata.org/data-details) · [License](https://www.vispubdata.org/license) · [OpenAlex data](https://help.openalex.org/data/works/attributes/)
