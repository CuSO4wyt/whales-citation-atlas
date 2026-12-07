# Citation Atlas collections

The default collection contains [IEEE VIS research papers and internal citations](ieee-vis/README.md). The files in this directory preserve the original NJU HCI sample.

## Nanjing University HCI

The seed set is the complete set returned by OpenAlex for Nanjing University (I881766915), primary-topic subfield Human–Computer Interaction (1709), and publication dates in 2018–2023. It measures this particular OpenAlex classification. A paper with a different primary subfield can still contain HCI research.

| File or field | Meaning |
| --- | --- |
| `works.csv` | One OpenAlex work per row. Use `is_seed = 1` for publication counts. |
| `id`, `title`, `year` | OpenAlex work ID, display name and publication year. Append the ID to `https://openalex.org/` to inspect the work. |
| `field`, `subfield`, `topic` | OpenAlex primary-topic hierarchy. Missing labels appear as “Unclassified”. |
| `is_seed` | 1 for the institution query and 0 for a shared reference added as context. |
| `cited_by_count` | OpenAlex citations at retrieval, over the entire database. |
| `citations.csv` | A distinct directed edge from a seed (`citing_id`) to a retained work (`cited_id`). Both endpoints occur in `works.csv`. |
| `seed_references.json` | Original reference IDs for each seed, including references outside the displayed graph. |
| `manifest.json` | Source filter, retrieval date, neighbor selection rule, coverage, components and file digests. |

The 58 seed papers cite a further 40 retained works. These are the most widely shared non-seed references, breaking ties by ID. The 250 edges are a bounded view of the citation network. Isolated seeds remain in the paper table. A paper's degree in this network and its database-wide citation count measure different things.

To refresh into a new directory, run `python3 scripts/fetch_snapshot.py --output /path/to/empty/directory`. It requires curl and internet access. You can supply `OPENALEX_API_KEY` if your network's anonymous budget is exhausted. The included snapshot works offline and is distributed as [OpenAlex CC0 data](https://openalex.org/).
