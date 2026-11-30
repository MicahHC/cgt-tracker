/**
 * PFM-aligned classification for ClinicalTrials.gov studies.
 *
 * Source of truth: "Precision for Medicine: Target Therapeutic Areas and
 * Modalities" (Knowledge Lake, processed by V2). The brief names nine modality
 * records and these therapeutic areas: oncology and rare disease (primary);
 * autoimmune/inflammation/respiratory, immunology, neurology and muscle
 * (secondary); cardiovascular, obesity and diabetes (small-molecule fit notes).
 *
 * Classification uses structured registry data first (intervention type, drug
 * and condition MeSH terms with ancestors) and names/descriptions second. Every
 * result carries the rule that matched so a reviewer can audit it.
 */

export const PFM_MODALITIES = [
  "Cell therapy",
  "AAV & viral vector gene therapy",
  "Radiopharmaceutical",
  "Checkpoint inhibitor / IO",
  "Antibody-drug conjugate",
  "mAb & large-molecule biologic",
  "Small molecule targeted therapy",
  "Biosimilar",
  "Peptide & oligonucleotide",
] as const;
export const OUTSIDE_DRUG = "Other drug (outside PFM modalities)";
export const OUTSIDE_NON_DRUG = "Non-drug intervention (outside PFM)";
export const UNCLASSIFIED = "Unclassified - review required";

export const TA_GROUPS = [
  "Oncology",
  "Autoimmune, inflammation & respiratory",
  "Neurology & muscle",
  "Cardiovascular",
  "Obesity & diabetes",
  "Infectious disease",
  "Other",
] as const;

export type Classification = {
  modality: string;
  modality_detail: string;
  modalities: string[];
  therapeutic_area_group: string;
  therapeutic_area_groups: string[];
  oncology_type: string | null;
  rare_disease: boolean;
  sponsor_class: string;
  intervention_types: string[];
  pfm_flags: string[];
  classification_basis: string;
};

// anyText: also search intervention descriptions. Off by default, because
// descriptions often name comparators or prior therapy ("or a biosimilar").
// primaryOnly: search only the title and each drug's primary name. NCI lists
// "X biosimilar" among alternate names of the reference product.
type Rule = { modality: string; detail: string; pattern: RegExp; anyText?: boolean; primaryOnly?: boolean };

// Order matters: the first match becomes the primary modality. More specific
// constructs (radioligand, ADC, engineered cells) precede broad classes (mAb).
const MODALITY_RULES: Rule[] = [
  { modality: "Radiopharmaceutical", detail: "Radioligand / therapeutic isotope", pattern: /lutetium|\blu-?177\b|177-?lu|actinium|\bac-?225\b|225-?ac|radioligand|radiopharmaceutical therap|radium-?223|xofigo|psma-?617|pluvicto|lutathera|iobenguane|i-?131|iodine-?131|yttrium-?90.*(antibod|ibritumomab)|ibritumomab|tositumomab|bexxar|zevalin|\bthorium-?227|lead-?212|\b212pb\b|astatine/ },
  { modality: "Antibody-drug conjugate", detail: "ADC", pattern: /antibody.?drug conjugate|\badcs?\b|vedotin|deruxtecan|govitecan|emtansine|ozogamicin|mafodotin|tesirine|soravtansine|duocarmazine|\bdxd\b|enhertu|trodelvy|padcev|kadcyla|adcetris|tivdak|elahere|datroway|zynlonta|besponsa|mylotarg/ },
  { modality: "Cell therapy", detail: "CAR-NK", pattern: /car.?nk|chimeric antigen receptor.{0,20}(nk|natural killer)/, anyText: true },
  { modality: "Cell therapy", detail: "CAR-T", pattern: /car.?t\b|car-t|cart\b|chimeric antigen receptor|cabtagene|autoleucel|lisocabtagene|axicabtagene|tisagenlecleucel|idecabtagene|ciltacabtagene|brexucabtagene|obecabtagene|anitocabtagene|kymriah|yescarta|breyanzi|abecma|carvykti|tecartus|aucatzyl/, anyText: true },
  { modality: "Cell therapy", detail: "TCR-T", pattern: /tcr.?t\b|t.?cell receptor.{0,25}(t.?cell|therap|engineered)|afamitresgene|afami-cel|lete-cel|letetresgene|tecelra/, anyText: true },
  { modality: "Cell therapy", detail: "TIL", pattern: /tumou?r.?infiltrating lymphocyte|\btils?\b|lifileucel|amtagvi/ },
  { modality: "Cell therapy", detail: "NK cell", pattern: /\bnk.?cell|natural killer cell/ },
  { modality: "Cell therapy", detail: "Other engineered / immune cell", pattern: /genetically modified .{0,40}t.?cells?|engineered .{0,20}t.?cells?|regulatory t.?cell|\btregs?\b|virus.?specific t.?cell|cytotoxic t.?lymphocyte|\bctls?\b|gamma.?delta t|dendritic cell vaccine|\b\w+-cel\b|\b\w+leucel\b|\b\w+temcel\b/ },
  { modality: "Cell therapy", detail: "MSC / regenerative cell", pattern: /mesenchymal (stem|stromal)|\bmscs?\b|induced pluripotent|\bipsc|islet cell|retinal pigment epithelium cell/ },
  { modality: "Peptide & oligonucleotide", detail: "Antisense oligonucleotide", pattern: /antisense|\basos?\b|oligonucleotide|\w+rsen\b|nusinersen|tofersen|eplontersen|inotersen|olezarsen|spinraza|qalsody/ },
  { modality: "Peptide & oligonucleotide", detail: "siRNA / RNAi", pattern: /\bsirna|small interfering|\brnai\b|\w+siran\b|inclisiran|patisiran|vutrisiran|givosiran|lumasiran|nedosiran|leqvio|onpattro|amvuttra/ },
  { modality: "Peptide & oligonucleotide", detail: "mRNA", pattern: /mrna.?\d{3,}|mrna (vaccine|therap|cancer vaccine|-based)|lipid nanoparticle|\w+ autogene\b|intismeran/ },
  { modality: "AAV & viral vector gene therapy", detail: "AAV / viral vector", pattern: /\baav\d*\b|adeno.?associated|lentivir|retrovir|viral vector|\bvector\b|gene therapy|gene transfer|\w+parvovec\b|\w+vec\b|onasemnogene|voretigene|valoctocogene|etranacogene|fidanacogene|delandistrogene|zolgensma|luxturna|roctavian|hemgenix|elevidys|beqvez|kebilidi|lenmeldy|skysona|zynteglo|casgevy|lyfgenia/, anyText: true },
  { modality: "AAV & viral vector gene therapy", detail: "Gene editing", pattern: /crispr|\bcas9\b|base edit|prime edit|gene edit|zinc finger nuclease|\btalens?\b|exagamglogene|exa-cel/, anyText: true },
  { modality: "AAV & viral vector gene therapy", detail: "Oncolytic virus", pattern: /oncolytic|talimogene|t-vec|imlygic|vaccinia.{0,20}(oncolytic|armed)|reovirus|herpes simplex virus.{0,20}(oncolytic|engineered)/ },
  { modality: "AAV & viral vector gene therapy", detail: "Tumor vaccine", pattern: /(cancer|tumou?r|neoantigen|personali[sz]ed neoantigen|dendritic cell|peptide|tumou?r cell|whole.?cell) vaccine/ },
  { modality: "Biosimilar", detail: "Biosimilar / comparator", pattern: /biosimilar|interchangeab|proposed (bio)?similar|comparative (clinical )?(efficacy|pk|pharmacokinetic)/, primaryOnly: true },
  { modality: "Checkpoint inhibitor / IO", detail: "PD-1/PD-L1/CTLA-4/LAG-3/TIGIT", pattern: /pembrolizumab|nivolumab|atezolizumab|durvalumab|avelumab|cemiplimab|dostarlimab|retifanlimab|toripalimab|tislelizumab|sintilimab|camrelizumab|penpulimab|serplulimab|cosibelimab|ipilimumab|tremelimumab|relatlimab|tiragolumab|domvanalimab|vibostolimab|botensilimab|balstilimab|anti.?pd.?l?-?1|anti.?ctla.?4|anti.?lag.?3|anti.?tigit|checkpoint (inhibitor|blockade)|keytruda|opdivo|tecentriq|imfinzi|bavencio|libtayo|jemperli|yervoy|opdualag|zynyz|loqtorzi|tevimbra/ },
  { modality: "mAb & large-molecule biologic", detail: "Bispecific antibody", pattern: /bispecific|bi-?specific|\bbite\b|t.?cell engager|blinatumomab|teclistamab|talquetamab|elranatamab|epcoritamab|glofitamab|mosunetuzumab|tarlatamab|amivantamab|zanidatamab|ivonescimab|tebentafusp/ },
  { modality: "mAb & large-molecule biologic", detail: "Monoclonal antibody", pattern: /monoclonal antibod|\b\w+mab\b|antibody therap/ },
  { modality: "mAb & large-molecule biologic", detail: "Protein / other biologic", pattern: /fusion protein|\b\w+cept\b|enzyme replacement|recombinant (human )?(protein|factor|enzyme)|\b\w+ase alfa\b|\b\w+ alfa\b|interleukin-?\d|interferon|immunoglobulin|\bivig\b|albumin fusion|growth hormone|insulin\b(?! resistance)/ },
  { modality: "Peptide & oligonucleotide", detail: "Therapeutic peptide", pattern: /\bpeptide\b(?! (vaccine|antigen))|glp-?1 (receptor )?agonist|semaglutide|tirzepatide|liraglutide|dulaglutide|retatrutide|survodutide|\b\w+tide\b|pegylated/ },
  { modality: "Small molecule targeted therapy", detail: "Targeted small molecule", pattern: /\b\w+(tinib|ciclib|parib|lisib|rasib|rafenib|metinib|degib|zomib|stat)\b|kinase inhibitor|parp inhibitor|kras|egfr inhibitor|alk inhibitor|btk inhibitor|cdk4\/6|menin inhibitor|bcl-?2 inhibitor|venetoclax|degrader|protac/ },
];

const NON_DRUG_TYPES = new Set(["BEHAVIORAL", "DEVICE", "PROCEDURE", "DIAGNOSTIC_TEST", "DIETARY_SUPPLEMENT", "RADIATION", "OTHER", "COMBINATION_PRODUCT"]);
const TRANSPLANT_ONLY = /stem cell (transplant|infusion|rescue|support)|hematopoietic (stem )?cell transplant|bone marrow transplant|cord blood transplant|\bhsct\b|\bhct\b|allogeneic transplant|autologous transplant|donor lymphocyte infusion/;
const GENETIC_TESTING = /in situ hybridization|polymerase chain reaction|\bpcr\b|cytogenetic|heterozygosity|microarray|polymorphism|gene expression|expression (analysis|profil)|mutation analysis|dna analysis|rna analysis|genetic analysis|germline|genetic test|genomic test|sequencing|genotyp|screening|counsel|pharmacogen|biomarker test/;
const DIAGNOSTIC_ISOTOPE = /ga-?68|gallium-?68|f-?18|fluorine-?18|18f|fluciclovine|piflufolastat|flotufolastat|\bpet\b|imaging|tc-?99m|zr-?89|cu-?64/;

const HEME = /leukemia|leukaemia|lymphoma|myeloma|myelodysplastic|hematologic (malignan|neoplasm)|myeloproliferative|waldenstr|macroglobulinemia|plasma cell/;

type TaRule = { group: (typeof TA_GROUPS)[number]; mesh: RegExp; text: RegExp };
const TA_RULES: TaRule[] = [
  { group: "Oncology", mesh: /^neoplasms$|neoplasms by|neoplastic processes|^leukemia|^lymphoma|multiple myeloma/, text: /cancer|tumou?r|carcinoma|lymphoma|leukemia|leukaemia|myeloma|sarcoma|melanoma|glioma|glioblastoma|neoplasm|malignan|metasta|blastoma|myelodysplastic/ },
  { group: "Autoimmune, inflammation & respiratory", mesh: /autoimmune diseases|arthritis, rheumatoid|lupus erythematosus|inflammatory bowel|crohn|colitis, ulcerative|psoriasis|dermatitis|skin diseases, eczematous|asthma|pulmonary disease, chronic obstructive|respiratory tract diseases|lung diseases, obstructive|sjogren|vasculitis|spondylarthritis|multiple sclerosis|myasthenia gravis|hidradenitis|urticaria|alopecia areata|vitiligo|eosinophilic/, text: /rheumatoid|lupus|\bsle\b|crohn|ulcerative colitis|inflammatory bowel|psoria|atopic dermatitis|eczema|asthma|copd|chronic obstructive|sj[oö]gren|vasculitis|spondyl|autoimmun|myasthenia|hidradenitis|urticaria|alopecia areata|vitiligo|eosinophilic/ },
  { group: "Neurology & muscle", mesh: /nervous system diseases|neuromuscular diseases|muscular diseases|neurodegenerative|dementia|movement disorders|epilepsy|muscular dystroph/, text: /alzheimer|parkinson|als\b|amyotrophic|huntington|epilep|seizure|spinal muscular atrophy|\bsma\b|duchenne|muscular dystroph|neuropath|ataxia|myopathy|dementia|multiple sclerosis|migraine|stroke/ },
  { group: "Cardiovascular", mesh: /cardiovascular diseases|heart diseases|vascular diseases|hypertension|hyperlipidemias|cardiomyopath/, text: /cardi|heart failure|coronary|atrial fibrillation|hypertension|atheroscler|hypercholesterol|dyslipid|lipoprotein\(a\)|amyloid cardiomyopathy|myocardial/ },
  { group: "Obesity & diabetes", mesh: /diabetes mellitus|obesity|overweight|insulin resistance/, text: /diabet|obesit|overweight|weight loss|glyc[ae]mic|insulin resistance|\bmash\b|\bnash\b/ },
  { group: "Infectious disease", mesh: /infections|communicable diseases|virus diseases|bacterial infections/, text: /hiv|hepatitis b|hepatitis c|covid|sars-cov|influenza|infection|tubercul|cytomegalovirus|\bcmv\b|rsv/ },
];
const RARE_MESH = /rare diseases|genetic diseases, inborn|congenital, hereditary|inborn errors|lysosomal storage|hemophilia|sickle cell|thalass|muscular dystroph|spinal muscular atrophy|cystic fibrosis/;
const RARE_TEXT = /\brare\b|orphan|ultra-?rare|hemophilia|sickle cell|thalass|duchenne|spinal muscular atrophy|cystic fibrosis|huntington|fabry|pompe|gaucher|mucopolysacchar|amyloidosis|retinitis pigmentosa|leber|batten|rett|angelman|phenylketon|wilson disease|pku\b/;

export function classifyStudy(study: Record<string, any>): Classification {
  const protocol = study.protocolSection ?? {};
  const derived = study.derivedSection ?? {};
  const interventions: any[] = protocol.armsInterventionsModule?.interventions ?? [];
  const types = [...new Set(interventions.map((i) => String(i.type ?? "").toUpperCase()).filter(Boolean))];
  const nameText = interventions.map((i) => [i.name, ...(i.otherNames ?? [])].filter(Boolean).join(" ")).join(" | ").toLowerCase();
  const primaryText = `${String(protocol.identificationModule?.briefTitle ?? "")} | ${interventions.map((i) => i.name ?? "").join(" | ")}`.toLowerCase();
  const descriptionText = interventions.map((i) => i.description ?? "").join(" | ").toLowerCase();
  const interventionMesh = [...(derived.interventionBrowseModule?.meshes ?? []), ...(derived.interventionBrowseModule?.ancestors ?? [])].map((m: any) => String(m.term).toLowerCase());
  const title = String(protocol.identificationModule?.briefTitle ?? "").toLowerCase();
  const keywords = (protocol.conditionsModule?.keywords ?? []).join(" ").toLowerCase();
  const text = `${title} | ${nameText} | ${keywords}`;
  const fullText = `${text} | ${descriptionText}`;
  const sponsorClass = String(protocol.sponsorCollaboratorsModule?.leadSponsor?.class ?? "UNKNOWN");

  // --- Modality -----------------------------------------------------------
  const matched: { modality: string; detail: string; basis: string }[] = [];
  for (const rule of MODALITY_RULES) {
    const haystack = rule.primaryOnly ? primaryText : rule.anyText ? fullText : text;
    const hit = rule.pattern.exec(haystack);
    if (hit) matched.push({ modality: rule.modality, detail: rule.detail, basis: `${haystack === fullText ? "description" : "name/title"}: ${hit[0]}` });
  }
  if (interventionMesh.some((t) => t.startsWith("antibodies, monoclonal"))) {
    matched.push({ modality: "mAb & large-molecule biologic", detail: "Monoclonal antibody", basis: "drug MeSH: Antibodies, Monoclonal" });
  }
  if (types.includes("GENETIC") && !GENETIC_TESTING.test(text)) {
    matched.push({ modality: "AAV & viral vector gene therapy", detail: "Genetic intervention", basis: "intervention type: GENETIC" });
  }

  // Diagnostic-only isotopes are imaging agents, not radioligand therapy.
  let candidates = matched.filter((m) => !(m.modality === "Radiopharmaceutical" && DIAGNOSTIC_ISOTOPE.test(text) && !/lutetium|actinium|radium|i-?131|iodine-?131|thorium|lead-?212|therap/.test(text)));
  // A transplant procedure alone is not a PFM cell therapy.
  const transplantOnly = TRANSPLANT_ONLY.test(text) && !candidates.some((m) => m.modality === "Cell therapy" && !["MSC / regenerative cell", "Other engineered / immune cell"].includes(m.detail));
  if (transplantOnly) candidates = candidates.filter((m) => m.modality !== "Cell therapy");

  const modalities = [...new Set(candidates.map((m) => m.modality))];
  let modality: string, detail: string, basis: string;
  if (candidates.length) {
    ({ modality, detail, basis } = candidates[0]);
  } else if (!interventions.length) {
    modality = UNCLASSIFIED; detail = "No intervention listed"; basis = "no interventions in registry record";
  } else if (types.every((t) => NON_DRUG_TYPES.has(t))) {
    modality = OUTSIDE_NON_DRUG; detail = transplantOnly ? "Transplant procedure" : types.map((t) => t.toLowerCase()).join(", "); basis = `intervention types: ${types.join(", ")}`;
  } else if (types.includes("BIOLOGICAL") && !transplantOnly) {
    modality = "mAb & large-molecule biologic"; detail = /vaccin/.test(text) ? "Vaccine (fair fit)" : "Other biologic"; basis = "intervention type: BIOLOGICAL";
    modalities.push(modality);
  } else {
    modality = OUTSIDE_DRUG; detail = transplantOnly ? "Transplant conditioning / chemotherapy" : "Small molecule / chemotherapy / other drug"; basis = `intervention types: ${types.join(", ")}`;
  }

  // --- Therapeutic area ---------------------------------------------------
  const conditionMesh = [...(derived.conditionBrowseModule?.meshes ?? []), ...(derived.conditionBrowseModule?.ancestors ?? [])].map((m: any) => String(m.term).toLowerCase());
  const conditionText = `${(protocol.conditionsModule?.conditions ?? []).join(" | ")} | ${keywords} | ${title}`.toLowerCase();
  const groups = TA_RULES.filter((rule) => conditionMesh.some((t) => rule.mesh.test(t)) || rule.text.test(conditionText)).map((rule) => rule.group);
  const taGroups = groups.length ? groups : ["Other"];
  const oncologyType = taGroups.includes("Oncology") ? (HEME.test(conditionText) || conditionMesh.some((t) => HEME.test(t)) ? "Hematologic" : "Solid tumor") : null;
  const rare = conditionMesh.some((t) => RARE_MESH.test(t)) || RARE_TEXT.test(conditionText);

  // --- PFM caution flags (from the brief's poor-fit notes) ------------------
  const flags: string[] = [];
  if (sponsorClass !== "INDUSTRY") flags.push("Academic / non-industry sponsor");
  if (oncologyType === "Hematologic" && (modality === "Radiopharmaceutical" || modality === "Antibody-drug conjugate")) flags.push("Heme malignancy: poor fit for this modality");
  if (modality === OUTSIDE_DRUG || modality === OUTSIDE_NON_DRUG) flags.push("Outside PFM modalities");

  return {
    modality, modality_detail: detail, modalities: modalities.length ? modalities : [modality],
    therapeutic_area_group: taGroups[0], therapeutic_area_groups: taGroups, oncology_type: oncologyType,
    rare_disease: rare, sponsor_class: sponsorClass, intervention_types: types, pfm_flags: flags,
    classification_basis: basis,
  };
}
