# PFM trial taxonomy: validation (2026-11-30)

Source brief: *Precision for Medicine: Target Therapeutic Areas and Modalities*
(Knowledge Lake, processed by V2). Classifier:
`supabase/functions/capture-trial-market-snapshot/classify.ts`.

## Method

- Pulled every study for the 41 registry queries (U.S. sites; recruiting,
  active, enrolling by invitation, not yet recruiting, completed): 36,593
  registry matches, 21,502 unique studies. Every query's page count matched
  ClinicalTrials.gov's own total.
- Classified each study from structured registry data first (intervention
  type, drug and condition MeSH terms with ancestors), then titles and drug
  names. Intervention descriptions are used only for engineered cells and
  viral vectors, because they often name comparators or prior therapy.
- Reviewed random samples per modality and reference agents.

## Results

| Modality | Studies | Share |
|---|---:|---:|
| mAb & large-molecule biologic | 6,411 | 29.8% |
| Other drug (outside PFM modalities) | 4,459 | 20.7% |
| Checkpoint inhibitor / IO | 2,822 | 13.1% |
| Small molecule targeted therapy | 1,624 | 7.6% |
| Non-drug intervention (outside PFM) | 1,606 | 7.5% |
| Cell therapy | 1,403 | 6.5% |
| AAV & viral vector gene therapy | 1,156 | 5.4% |
| Antibody-drug conjugate | 778 | 3.6% |
| Peptide & oligonucleotide | 709 | 3.3% |
| Radiopharmaceutical | 250 | 1.2% |
| Unclassified (no intervention listed) | 245 | 1.1% |
| Biosimilar | 39 | 0.2% |

Previous classifier on the same registry scope: 84% unclassified.

Therapeutic area (primary): Oncology 67.7% (solid 10,453; heme 4,104),
autoimmune/inflammation/respiratory 7.9%, neurology & muscle 4.7%,
infectious 3.3%, cardiovascular 2.4%, obesity & diabetes 1.9%, other 12.0%.
Rare / genetic: 1,640 studies (MeSH-based estimate).

Reference agents: Lu-PSMA-617 11/12 radiopharmaceutical; trastuzumab
deruxtecan 122/122 ADC; onasemnogene 6/6 gene therapy; tisagenlecleucel 11/12
cell therapy; inclisiran 12/12 and nusinersen 1/1 oligonucleotide;
pembrolizumab 1,065/1,282 checkpoint (the rest are combinations led by a more
specific modality such as an ADC or cell therapy).

## Fixes made during validation

- Biosimilar matched NCI trials whose drugs list "X biosimilar" as an alternate
  name, and the FDA four-letter suffix (given to all new biologics). Biosimilar
  now matches only the title or a drug's primary name.
- "Radiation + immunotherapy" matched radioimmunotherapy; removed.
- Flu vaccines "in children with cancer" matched tumor vaccine; tumor vaccine
  now requires "<cancer|tumor|neoantigen|peptide> vaccine".
- "mRNA expression" biomarker studies matched mRNA therapy; mRNA now requires a
  product code, vaccine/therapy wording or lipid nanoparticle.
- Genetic assays (PCR, FISH, polymorphism analysis) typed GENETIC no longer
  count as gene therapy; genetically modified T cells count as cell therapy.
- Stem-cell transplant, infusion or rescue alone is a procedure, not a PFM cell
  therapy.

## Known limits

- Biosimilar recall is low: most U.S. biosimilar trials use code names without
  the word "biosimilar".
- Rare disease is an estimate from MeSH (inborn genetic diseases and named rare
  conditions); the registry has no orphan-designation flag.
- One primary modality per study; combinations keep every match in
  `modalities`.
- U.S.-site filter only: the brief's APAC / Eastern Europe / LATAM-heavy caution
  cannot be assessed without site counts.
- COMPLETED studies are included in the snapshot; filter by status for active
  pipeline views.
