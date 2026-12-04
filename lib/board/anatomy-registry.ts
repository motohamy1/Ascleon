import { LabSceneDescriptor, LessonTone } from "@/types/lesson-board";
import { findElementInText } from "./elements-data";

export interface AnatomyPackSpec {
  id: string;
  label: string;
  glbFile: string;
  keywords: RegExp;
  defaultMeshes: string[];
  attribution: string;
  hasBuiltinHubmap: boolean;
}

export const ANATOMY_PACK_CATALOG: readonly AnatomyPackSpec[] = [
  {
    id: "heart",
    label: "Human Heart & Great Vessels",
    glbFile: "heart.glb",
    keywords:
      /\b(heart|cardiac|myocard\w*|ventric\w*|atri(?:um|al|a)|mitral|tricuspid|aort\w*|coronary|pericard\w*|endocard\w*|valv\w*|septum)\b|القلب|قلب|صمام|بطين|أذين|شريان/i,
    defaultMeshes: ["left_ventricle", "right_ventricle", "interventricular_septum", "left_cardiac_atrium"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "brain",
    label: "Human Brain & Cerebral Structures",
    glbFile: "brain.glb",
    keywords:
      /\b(brain|cerebr\w*|cortex|hippocamp\w*|cerebell\w*|brainstem|thalam\w*|hypothalam\w*|amygdala|meninges|basal ganglia|stroke)\b|دماغ|الدماغ|مخ|المخ|قشرة مخية/i,
    defaultMeshes: ["cerebral_cortex", "cerebellum", "hippocampus", "brainstem"],
    attribution: "NIH HuBMAP / Allen Brain Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "lungs",
    label: "Lungs & Respiratory System",
    glbFile: "lungs.glb",
    keywords:
      /\b(lung\w*|pulmonary|alveol\w*|pleura\w*|pneumothorax|respirat\w*|emphysema|asthma|pneumonia)\b|رئة|الرئة|رئتين/i,
    defaultMeshes: ["lung", "lobe", "bronch"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "bronchi",
    label: "Main Bronchi & Bronchial Tree",
    glbFile: "bronchi.glb",
    keywords: /\b(bronch\w*|carina|bronchiole\w*|bronchitis|bronchiectasis)\b|شعبة هوائية|قصبات/i,
    defaultMeshes: ["main_bronchus", "bronchus"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "trachea",
    label: "Trachea & Upper Airway",
    glbFile: "trachea.glb",
    keywords: /\b(trachea\w*|windpipe|tracheostomy)\b|قصبة هوائية/i,
    defaultMeshes: ["trachea"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "larynx",
    label: "Larynx & Vocal Apparatus",
    glbFile: "larynx.glb",
    keywords: /\b(laryn\w*|vocal cord\w*|glottis|epiglottis|cricoid|thyroid cartilage)\b|حنجرة|الحنجرة/i,
    defaultMeshes: ["larynx", "epiglottis", "thyroid_cartilage"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "kidney",
    label: "Kidney, Renal Cortex & Pelvis",
    glbFile: "kidney.glb",
    keywords:
      /\b(kidney\w*|renal|nephron|glomerul\w*|bowman|loop of henle|podocyte|nephrotic|nephritic)\b|كلية|الكلية|كلى|كبيبة/i,
    defaultMeshes: ["renal_cortex", "renal_medulla", "renal_papilla", "hilum"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "ureter",
    label: "Ureter & Renal Pelvis Tract",
    glbFile: "ureter.glb",
    keywords: /\b(ureter\w*|hydronephrosis|ureteropelvic)\b|حالب/i,
    defaultMeshes: ["ureter"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "urinary-bladder",
    label: "Urinary Bladder & Trigone",
    glbFile: "urinary-bladder.glb",
    keywords: /\b(bladder|detrusor|cystitis|trigone|urothel\w*)\b|مثانة|المثانة/i,
    defaultMeshes: ["urinary_bladder", "detrusor"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "liver",
    label: "Liver & Hepatic Lobes",
    glbFile: "liver.glb",
    keywords:
      /\b(liver|hepatic|cirrhosis|hepatit\w*|biliary|gallbladder|bile duct|portal vein)\b|كبد|الكبد|مرارة/i,
    defaultMeshes: ["liver", "hepatic_lobule", "caudate"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "pancreas",
    label: "Pancreas & Ductal Islets",
    glbFile: "pancreas.glb",
    keywords: /\b(pancrea\w*|islets of langerhans|exocrine pancreas)\b|بنكرياس|البنكرياس/i,
    defaultMeshes: ["pancreas", "pancreatic_duct"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "spleen",
    label: "Spleen & Splenic Hilum",
    glbFile: "spleen.glb",
    keywords: /\b(spleen|splenic|splenomegaly)\b|طحال|الطحال/i,
    defaultMeshes: ["spleen"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "colon",
    label: "Large Intestine / Colon",
    glbFile: "colon.glb",
    keywords:
      /\b(colon|large intestine|cecum|rectum|sigmoid|colitis|crohn|diverticul\w*)\b|قولون|القولون|أمعاء غليظة/i,
    defaultMeshes: ["colon", "ascending", "transverse", "descending"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "small-intestine",
    label: "Small Intestine (Duodenum–Ileum)",
    glbFile: "small-intestine.glb",
    keywords: /\b(small intestine|duodenum|jejunum|ileum|villi|celiac)\b|أمعاء دقيقة/i,
    defaultMeshes: ["small_intestine", "duodenum"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "knee",
    label: "Knee Joint, Meniscus & Cruciates",
    glbFile: "knee.glb",
    keywords:
      /\b(knee|meniscus|acl|pcl|cruciate|patella|femur|tibia|collateral ligament)\b|الركبة|ركبة/i,
    defaultMeshes: ["femur", "tibia", "patella", "meniscus", "anterior_cruciate"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "pelvis",
    label: "Pelvic Girdle & Acetabulum",
    glbFile: "pelvis.glb",
    keywords: /\b(pelvis|pelvic|acetabul\w*|ilium|ischium|pubic|hip joint|sacroiliac)\b|حوض|الحوض/i,
    defaultMeshes: ["pelvis", "ilium", "acetabulum"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "spinal-cord",
    label: "Spinal Cord & Nerve Roots",
    glbFile: "spinal-cord.glb",
    keywords:
      /\b(spinal cord|vertebra\w*|cervical spine|thoracic spine|lumbar spine|intervertebral|radiculopath\w*|sciatica)\b|حبل شوكي|عمود فقري|فقرات|فقرة/i,
    defaultMeshes: ["spinal_cord", "cervical", "lumbar"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "eye",
    label: "Human Eye Globe, Lens & Retina",
    glbFile: "eye.glb",
    keywords:
      /\b(eye|retina\w*|cornea\w*|uvea|optic nerve|glaucoma|cataract|macula\w*|iris|pupil)\b|عين|العين|شبكية|قرنية/i,
    defaultMeshes: ["cornea", "lens", "retina", "optic_nerve"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "uterus",
    label: "Uterus, Cervix & Endometrium",
    glbFile: "uterus.glb",
    keywords: /\b(uterus|uterine|endometri\w*|myometri\w*|cervix|cervical os)\b|رحم|الرحم/i,
    defaultMeshes: ["uterus", "endometrium"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "ovary",
    label: "Ovary & Follicular Cortex",
    glbFile: "ovary.glb",
    keywords: /\b(ovary|ovarian|pcos|follicle\w*|corpus luteum|oocyte)\b|مبيض|المبيض/i,
    defaultMeshes: ["ovary"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "prostate",
    label: "Prostate Gland & Urethra",
    glbFile: "prostate.glb",
    keywords: /\b(prostate|prostatic|bph)\b|بروستاتا/i,
    defaultMeshes: ["prostate"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "lymph-node",
    label: "Lymph Node & Germinal Follicles",
    glbFile: "lymph-node.glb",
    keywords: /\b(lymph node|lymphadenopath\w*|lymphatic|lymphoma|germinal center)\b|عقدة ليمفاوية/i,
    defaultMeshes: ["lymph_node", "cortex"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "thymus",
    label: "Thymus Gland & Mediastinum",
    glbFile: "thymus.glb",
    keywords: /\b(thymus|thymoma|t-cell maturation)\b|غدة زعترية/i,
    defaultMeshes: ["thymus"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "palatine-tonsil",
    label: "Palatine Tonsil & Oropharynx",
    glbFile: "palatine-tonsil.glb",
    keywords: /\b(tonsil\w*|tonsillitis|waldeyer)\b|لوزتين/i,
    defaultMeshes: ["tonsil"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "sternum",
    label: "Sternum & Manubrium",
    glbFile: "sternum.glb",
    keywords: /\b(sternum|manubrium|xiphoid|sternal)\b|عظمة القص/i,
    defaultMeshes: ["sternum", "manubrium"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "placenta",
    label: "Placenta & Chorionic Villous Tree",
    glbFile: "placenta.glb",
    keywords: /\b(placenta\w*|chorionic vill\w*|umbilical|preeclampsia)\b|مشيمة|المشيمة/i,
    defaultMeshes: ["placenta"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "blood-vasculature",
    label: "Systemic Blood Vasculature Network",
    glbFile: "blood-vasculature.glb",
    keywords: /\b(vasculature|systemic circulation|vena cava|iliac artery|vascular tree)\b|أوعية دموية/i,
    defaultMeshes: ["aorta", "vena_cava"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
  {
    id: "skin",
    label: "Human Skin & Dermis Layers",
    glbFile: "skin.glb",
    keywords: /\b(dermis|epidermis|cutaneous|integument\w*|melanoma|psoriasis)\b|جلد|الجلد|بشرة/i,
    defaultMeshes: ["skin"],
    attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
    hasBuiltinHubmap: true,
  },
];

interface MoleculePattern {
  queryName: string;
  displayName: string;
  re: RegExp;
}

const KNOWN_COMPOUNDS: readonly MoleculePattern[] = [
  { queryName: "aspirin", displayName: "Aspirin (Acetylsalicylic Acid)", re: /\b(aspirin|acetylsalicylic acid)\b|أسبرين/i },
  { queryName: "acetaminophen", displayName: "Acetaminophen (Paracetamol)", re: /\b(acetaminophen|paracetamol)\b|باراسيتامول/i },
  { queryName: "ibuprofen", displayName: "Ibuprofen", re: /\b(ibuprofen)\b|إيبوبروفين/i },
  { queryName: "caffeine", displayName: "Caffeine", re: /\b(caffeine)\b|كافيين/i },
  { queryName: "glucose", displayName: "D-Glucose", re: /\b(glucose|dextrose)\b|جلوكوز/i },
  { queryName: "adenosine triphosphate", displayName: "ATP (Adenosine Triphosphate)", re: /\b(adenosine triphosphate|atp molecule)\b/i },
  { queryName: "adenosine", displayName: "Adenosine", re: /\b(adenosine)\b/i },
  { queryName: "dopamine", displayName: "Dopamine", re: /\b(dopamine)\b|دوبامين/i },
  { queryName: "epinephrine", displayName: "Epinephrine (Adrenaline)", re: /\b(epinephrine|adrenaline)\b|أدرينالين/i },
  { queryName: "norepinephrine", displayName: "Norepinephrine (Noradrenaline)", re: /\b(norepinephrine|noradrenaline)\b/i },
  { queryName: "serotonin", displayName: "Serotonin (5-HT)", re: /\b(serotonin|5-ht)\b|سيروتونين/i },
  { queryName: "acetylcholine", displayName: "Acetylcholine", re: /\b(acetylcholine)\b|أسيتيل كولين/i },
  { queryName: "histamine", displayName: "Histamine", re: /\b(histamine)\b|هيستامين/i },
  { queryName: "gamma-aminobutyric acid", displayName: "GABA", re: /\b(gaba|gamma-aminobutyric)\b/i },
  { queryName: "glutamate", displayName: "Glutamate", re: /\b(glutamate)\b/i },
  { queryName: "warfarin", displayName: "Warfarin", re: /\b(warfarin)\b|وارفارين/i },
  { queryName: "metformin", displayName: "Metformin", re: /\b(metformin)\b|ميتفورمين/i },
  { queryName: "penicillin", displayName: "Penicillin", re: /\b(penicillin)\b|بنسلين/i },
  { queryName: "amoxicillin", displayName: "Amoxicillin", re: /\b(amoxicillin)\b|أموكسيسيلين/i },
  { queryName: "vancomycin", displayName: "Vancomycin", re: /\b(vancomycin)\b/i },
  { queryName: "ciprofloxacin", displayName: "Ciprofloxacin", re: /\b(ciprofloxacin)\b/i },
  { queryName: "omeprazole", displayName: "Omeprazole", re: /\b(omeprazole)\b/i },
  { queryName: "atorvastatin", displayName: "Atorvastatin", re: /\b(atorvastatin)\b/i },
  { queryName: "furosemide", displayName: "Furosemide", re: /\b(furosemide)\b/i },
  { queryName: "digoxin", displayName: "Digoxin", re: /\b(digoxin)\b/i },
  { queryName: "propranolol", displayName: "Propranolol", re: /\b(propranolol)\b/i },
  { queryName: "amlodipine", displayName: "Amlodipine", re: /\b(amlodipine)\b/i },
  { queryName: "lisinopril", displayName: "Lisinopril", re: /\b(lisinopril)\b/i },
  { queryName: "losartan", displayName: "Losartan", re: /\b(losartan)\b/i },
  { queryName: "albuterol", displayName: "Albuterol (Salbutamol)", re: /\b(albuterol|salbutamol)\b/i },
  { queryName: "morphine", displayName: "Morphine", re: /\b(morphine)\b|مورفين/i },
  { queryName: "naloxone", displayName: "Naloxone", re: /\b(naloxone)\b/i },
  { queryName: "diazepam", displayName: "Diazepam", re: /\b(diazepam)\b/i },
  { queryName: "lidocaine", displayName: "Lidocaine", re: /\b(lidocaine)\b|ليدوكائين/i },
  { queryName: "levodopa", displayName: "Levodopa (L-DOPA)", re: /\b(levodopa|l-dopa)\b/i },
  { queryName: "sildenafil", displayName: "Sildenafil", re: /\b(sildenafil)\b/i },
  { queryName: "cholesterol", displayName: "Cholesterol", re: /\b(cholesterol)\b|كوليسترول/i },
  { queryName: "cortisol", displayName: "Cortisol", re: /\b(cortisol|hydrocortisone)\b|كورتيزول/i },
  { queryName: "testosterone", displayName: "Testosterone", re: /\b(testosterone)\b/i },
  { queryName: "estradiol", displayName: "Estradiol", re: /\b(estradiol|estrogen)\b/i },
  { queryName: "urea", displayName: "Urea", re: /\b(urea molecule|carbamide)\b|يوريا/i },
  { queryName: "lactic acid", displayName: "Lactic Acid", re: /\b(lactic acid|lactate)\b|حمض اللاكتيك/i },
  { queryName: "ethanol", displayName: "Ethanol", re: /\b(ethanol)\b|إيثانول/i },
  { queryName: "pyruvate", displayName: "Pyruvate", re: /\b(pyruvate|pyruvic acid)\b/i },
  { queryName: "citric acid", displayName: "Citric Acid", re: /\b(citric acid|citrate)\b/i },
  { queryName: "ascorbic acid", displayName: "Vitamin C (Ascorbic Acid)", re: /\b(vitamin c|ascorbic acid)\b/i },
  { queryName: "cholecalciferol", displayName: "Vitamin D3", re: /\b(vitamin d3?|cholecalciferol)\b/i },
  { queryName: "nicotine", displayName: "Nicotine", re: /\b(nicotine)\b/i },
  { queryName: "water", displayName: "Water (H2O)", re: /\b(water molecule|h2o)\b|جزيء الماء/i },
  { queryName: "methane", displayName: "Methane (CH4)", re: /\b(methane|ch4)\b/i },
  { queryName: "benzene", displayName: "Benzene (C6H6)", re: /\b(benzene ring|benzene|c6h6)\b/i },
];

const CURATED_PROTEIN_PATTERNS: Array<{
  pdbId: string;
  label: string;
  re: RegExp;
}> = [
  { pdbId: "1GZX", label: "Hemoglobin Tetramer & Heme (1GZX)", re: /\b(h[ae]moglobin|oxyhemoglobin tetramer|deoxyhemoglobin|1gzx)\b|هيموجلوبين/i },
  { pdbId: "4INS", label: "Human Insulin Hexamer (4INS)", re: /\b(insulin|4ins)\b|أنسولين/i },
  { pdbId: "1HZH", label: "IgG Antibody Structure (1HZH)", re: /\b(antibody|immunoglobulin|igg|fab|fc region|1hzh)\b|جسم مضاد/i },
  { pdbId: "1BNA", label: "B-DNA Double Helix (1BNA)", re: /\b(dna double helix|double helix|base pair|1bna)\b/i },
  { pdbId: "2RH1", label: "Beta-2 Adrenergic GPCR (2RH1)", re: /\b(beta.?2 adrenergic|gpcr structure|g-protein coupled receptor|2rh1)\b/i },
  { pdbId: "3B8E", label: "Na+/K+-ATPase Pump (3B8E)", re: /\b(na.?\/k.? atpase|sodium potassium pump|3b8e)\b/i },
  { pdbId: "6VXX", label: "SARS-CoV-2 Spike Glycoprotein (6VXX)", re: /\b(spike protein|sars-cov-2 spike|6vxx)\b/i },
  { pdbId: "1MBN", label: "Myoglobin Oxygen Binding (1MBN)", re: /\b(myoglobin|1mbn)\b/i },
  { pdbId: "1BKV", label: "Collagen Triple Helix (1BKV)", re: /\b(collagen|triple helix|1bkv)\b|كولاجين/i },
  { pdbId: "1J1E", label: "Cardiac Troponin Complex (1J1E)", re: /\b(troponin complex|cardiac troponin|1j1e)\b/i },
  { pdbId: "5IKR", label: "COX-2 Cyclooxygenase Enzyme (5IKR)", re: /\b(cox-2 enzyme|cyclooxygenase|5ikr)\b/i },
  { pdbId: "1LYZ", label: "Lysozyme Catalytic Cleft (1LYZ)", re: /\b(lysozyme|1lyz)\b/i },
  { pdbId: "1TUP", label: "p53 Tumor Suppressor–DNA (1TUP)", re: /\b(p53|tumor suppressor|1tup)\b/i },
  { pdbId: "1R42", label: "ACE2 Metallopeptidase (1R42)", re: /\b(ace2 receptor|ace2|1r42)\b/i },
  { pdbId: "1ATN", label: "Actin Filament Complex (1ATN)", re: /\b(actin filament|g-actin|1atn)\b/i },
  { pdbId: "1F88", label: "Rhodopsin Visual Receptor (1F88)", re: /\b(rhodopsin|1f88)\b/i },
  { pdbId: "1HNY", label: "Human Pancreatic Amylase (1HNY)", re: /\b(amylase|1hny)\b/i },
  { pdbId: "1TRN", label: "Human Trypsin Protease (1TRN)", re: /\b(trypsin|1trn)\b/i },
];

const GEOMETRY_3D_PATTERNS: Array<{
  shape: Extract<LabSceneDescriptor, { tier: "geometry-3d" }>["shape"];
  label: string;
  re: RegExp;
}> = [
  { shape: "cube", label: "Cube & 3D Unfolding Net", re: /\b(cube net|surface area of a cube|hexahedron|unfold(?:ing)? net)\b/i },
  { shape: "pyramid", label: "Square Pyramid & Unfolding Net", re: /\b(square pyramid|pyramid net|surface area of a pyramid)\b/i },
  { shape: "prism", label: "Triangular Prism & Net", re: /\b(triangular prism|prism net)\b/i },
  { shape: "octahedron", label: "Regular Octahedron & Net", re: /\b(octahedron|platonic solid)\b/i },
  { shape: "cylinder", label: "Cylinder & Curved Surface Net", re: /\b(volume of a cylinder|cylinder net|surface area of cylinder)\b/i },
  { shape: "cone", label: "Right Circular Cone & Sector Net", re: /\b(volume of a cone|slant height|cone net)\b/i },
  { shape: "dodecahedron", label: "Regular Dodecahedron", re: /\b(dodecahedron)\b/i },
];

const PHYSICS_3D_PATTERNS: Array<{
  preset: Extract<LabSceneDescriptor, { tier: "physics-3d" }>["preset"];
  label: string;
  re: RegExp;
}> = [
  { preset: "incline", label: "Inclined Plane & Free-Body Forces", re: /\b(inclin(?:ed)? plane|ramp friction|normal force|mg sin)\b/i },
  { preset: "pendulum", label: "Simple Pendulum & Harmonic Oscillation", re: /\b(pendulum|harmonic oscillation|restoring torque)\b/i },
  { preset: "spring", label: "Hooke's Law Spring Oscillator", re: /\b(hooke.?s law|spring constant|elastic potential)\b/i },
  { preset: "projectile", label: "Projectile Parabolic Motion", re: /\b(projectile motion|parabolic trajectory|launch angle)\b/i },
  { preset: "lever", label: "Fulcrum Lever & Rotational Torque", re: /\b(lever arm|fulcrum|mechanical advantage|rotational torque)\b/i },
  { preset: "gradient-descent", label: "3D Gradient Descent Optimization", re: /\b(gradient descent|loss landscape|cost bowl|learning rate)\b/i },
];

export function getAnatomyAssetBaseUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_3D_ASSETS_BASE_URL?.trim();
  if (!raw) return null;
  return raw.replace(/\/+$/, "");
}

export function buildPackUrl(file: string, packId?: string): string | null {
  const base = getAnatomyAssetBaseUrl();
  if (base) {
    const cleanFile = file.replace(/^\/+/, "");
    return `${base}/${cleanFile}`;
  }
  const cleanId = packId || file.replace(/\.glb$/i, "");
  return `/api/whiteboard/model-3d?pack=${encodeURIComponent(cleanId)}`;
}

export function matchReal3DAsset(
  corpus: string,
  sectionTitle = "",
  nodes: Array<{ id: string; text: string; tone?: LessonTone }> = []
): LabSceneDescriptor | null {
  if (!corpus || !corpus.trim()) return null;

  // 1. Small-molecule drugs & metabolites (live PubChem 3D conformers)
  for (const compound of KNOWN_COMPOUNDS) {
    if (compound.re.test(corpus)) {
      return {
        tier: "molecule-3d",
        title: sectionTitle
          ? `${sectionTitle} — ${compound.displayName}`
          : `${compound.displayName} (3D Conformer)`,
        compoundName: compound.queryName,
        style: "ball-and-stick",
        cam: "iso",
      };
    }
  }

  // 2. Real 3D Proteins / Enzymes / Nucleic Acids (live RCSB PDB)
  for (const prot of CURATED_PROTEIN_PATTERNS) {
    if (prot.re.test(corpus)) {
      return {
        tier: "protein-3d",
        title: sectionTitle ? `${sectionTitle} — ${prot.label}` : prot.label,
        pdbId: prot.pdbId,
        colorMode: "structure",
        cam: "iso",
      };
    }
  }

  // 3. Real 3D Periodic Elements (118 elements: Bohr shells / 3D quantum orbitals / crystal lattice)
  const elem = findElementInText(corpus);
  if (elem) {
    const wantsOrbitals = /\b(orbital|quantum|hybrid|subshell|sp3|sp2)\b/i.test(corpus);
    const wantsLattice = /\b(crystal|lattice|fcc|bcc|hcp|unit cell|metallic bond)\b/i.test(corpus);
    return {
      tier: "element-3d",
      title: sectionTitle
        ? `${sectionTitle} — ${elem.name} (${elem.symbol}, Z=${elem.z})`
        : `${elem.name} (${elem.symbol}, Z=${elem.z})`,
      atomicNumber: elem.z,
      symbol: elem.symbol,
      mode: wantsLattice ? "lattice" : wantsOrbitals ? "orbitals" : "bohr",
      cam: "iso",
    };
  }

  // 4. Real Segmented GLB Organs (28 HuBMAP HRA organ packs via zero-CORS streaming proxy)
  for (const pack of ANATOMY_PACK_CATALOG) {
    if (pack.keywords.test(corpus)) {
      const url = buildPackUrl(pack.glbFile, pack.id);
      if (url) {
        return {
          tier: "glb-anatomy",
          title: sectionTitle ? `${sectionTitle} — ${pack.label}` : pack.label,
          packId: pack.id,
          glbUrl: url,
          cam: "iso",
          highlightMeshes: pack.defaultMeshes,
          attribution: pack.attribution,
          labels: nodes.slice(0, 4).map((n, idx) => ({
            id: n.id,
            label: n.text,
            tone: n.tone,
            pos: [
              idx % 2 === 0 ? -0.65 : 0.65,
              0.5 - idx * 0.34,
              idx % 2 === 0 ? 0.25 : -0.2,
            ] as [number, number, number],
          })),
        };
      }
      break;
    }
  }

  // 5. Real Interactive 3D Geometry + Unfolding Nets
  for (const geom of GEOMETRY_3D_PATTERNS) {
    if (geom.re.test(corpus)) {
      return {
        tier: "geometry-3d",
        title: sectionTitle ? `${sectionTitle} — ${geom.label}` : geom.label,
        shape: geom.shape,
        unfold: 0,
        cam: "iso",
      };
    }
  }

  // 6. Real Interactive 3D Physics Laboratories
  for (const phys of PHYSICS_3D_PATTERNS) {
    if (phys.re.test(corpus)) {
      return {
        tier: "physics-3d",
        title: sectionTitle ? `${sectionTitle} — ${phys.label}` : phys.label,
        preset: phys.preset,
        cam: "iso",
      };
    }
  }

  return null;
}
