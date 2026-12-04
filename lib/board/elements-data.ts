export type ElementCategory =
  | "nonmetal"
  | "noble-gas"
  | "alkali-metal"
  | "alkaline-earth"
  | "metalloid"
  | "halogen"
  | "transition-metal"
  | "post-transition"
  | "lanthanide"
  | "actinide";

export type LatticeType = "fcc" | "bcc" | "hcp" | "diamond" | "molecular";

export interface ElementSpec {
  z: number;
  symbol: string;
  name: string;
  mass: number;
  category: ElementCategory;
  cpkHex: number;
  shells: number[];
  covalentRadius: number;
  vdwRadius: number;
  latticeType: LatticeType;
  electronConfig: string;
}

type RawElementTuple = readonly [
  z: number,
  symbol: string,
  name: string,
  mass: number,
  category: ElementCategory,
  cpkHex: number,
  shells: readonly number[],
  covalentRadius: number,
  vdwRadius: number,
  latticeType: LatticeType,
  electronConfig: string,
];

const RAW_ELEMENTS: readonly RawElementTuple[] = [
  [1, "H", "Hydrogen", 1.008, "nonmetal", 0xffffff, [1], 0.31, 1.2, "hcp", "1s1"],
  [2, "He", "Helium", 4.0026, "noble-gas", 0xd9ffff, [2], 0.28, 1.4, "hcp", "1s2"],
  [3, "Li", "Lithium", 6.94, "alkali-metal", 0xcc80ff, [2, 1], 1.28, 1.82, "bcc", "[He] 2s1"],
  [4, "Be", "Beryllium", 9.0122, "alkaline-earth", 0xc2ff00, [2, 2], 0.96, 1.53, "hcp", "[He] 2s2"],
  [5, "B", "Boron", 10.81, "metalloid", 0xffb5b5, [2, 3], 0.84, 1.92, "molecular", "[He] 2s2 2p1"],
  [6, "C", "Carbon", 12.011, "nonmetal", 0x334155, [2, 4], 0.76, 1.7, "diamond", "[He] 2s2 2p2"],
  [7, "N", "Nitrogen", 14.007, "nonmetal", 0x3050f8, [2, 5], 0.71, 1.55, "hcp", "[He] 2s2 2p3"],
  [8, "O", "Oxygen", 15.999, "nonmetal", 0xff0d0d, [2, 6], 0.66, 1.52, "molecular", "[He] 2s2 2p4"],
  [9, "F", "Fluorine", 18.998, "halogen", 0x90e050, [2, 7], 0.57, 1.47, "molecular", "[He] 2s2 2p5"],
  [10, "Ne", "Neon", 20.18, "noble-gas", 0xb3e3f5, [2, 8], 0.58, 1.54, "fcc", "[He] 2s2 2p6"],
  [11, "Na", "Sodium", 22.99, "alkali-metal", 0xab5cf2, [2, 8, 1], 1.66, 2.27, "bcc", "[Ne] 3s1"],
  [12, "Mg", "Magnesium", 24.305, "alkaline-earth", 0x8aff00, [2, 8, 2], 1.41, 1.73, "hcp", "[Ne] 3s2"],
  [13, "Al", "Aluminum", 26.982, "post-transition", 0xbfa6a6, [2, 8, 3], 1.21, 1.84, "fcc", "[Ne] 3s2 3p1"],
  [14, "Si", "Silicon", 28.085, "metalloid", 0xf0c8a0, [2, 8, 4], 1.11, 2.1, "diamond", "[Ne] 3s2 3p2"],
  [15, "P", "Phosphorus", 30.974, "nonmetal", 0xff8000, [2, 8, 5], 1.07, 1.8, "molecular", "[Ne] 3s2 3p3"],
  [16, "S", "Sulfur", 32.06, "nonmetal", 0xffff30, [2, 8, 6], 1.05, 1.8, "molecular", "[Ne] 3s2 3p4"],
  [17, "Cl", "Chlorine", 35.45, "halogen", 0x1ff01f, [2, 8, 7], 1.02, 1.75, "molecular", "[Ne] 3s2 3p5"],
  [18, "Ar", "Argon", 39.948, "noble-gas", 0x80d1e3, [2, 8, 8], 1.06, 1.88, "fcc", "[Ne] 3s2 3p6"],
  [19, "K", "Potassium", 39.098, "alkali-metal", 0x8f40d4, [2, 8, 8, 1], 2.03, 2.75, "bcc", "[Ar] 4s1"],
  [20, "Ca", "Calcium", 40.078, "alkaline-earth", 0x3dff00, [2, 8, 8, 2], 1.76, 2.31, "fcc", "[Ar] 4s2"],
  [21, "Sc", "Scandium", 44.956, "transition-metal", 0xe6e6e6, [2, 8, 9, 2], 1.7, 2.11, "hcp", "[Ar] 3d1 4s2"],
  [22, "Ti", "Titanium", 47.867, "transition-metal", 0xbfc2c7, [2, 8, 10, 2], 1.6, 2.1, "hcp", "[Ar] 3d2 4s2"],
  [23, "V", "Vanadium", 50.942, "transition-metal", 0xa6a6ab, [2, 8, 11, 2], 1.53, 2.05, "bcc", "[Ar] 3d3 4s2"],
  [24, "Cr", "Chromium", 51.996, "transition-metal", 0x8a99c7, [2, 8, 13, 1], 1.39, 2.0, "bcc", "[Ar] 3d5 4s1"],
  [25, "Mn", "Manganese", 54.938, "transition-metal", 0x9c7ac7, [2, 8, 13, 2], 1.39, 2.0, "bcc", "[Ar] 3d5 4s2"],
  [26, "Fe", "Iron", 55.845, "transition-metal", 0xe06633, [2, 8, 14, 2], 1.32, 2.0, "bcc", "[Ar] 3d6 4s2"],
  [27, "Co", "Cobalt", 58.933, "transition-metal", 0xf090a0, [2, 8, 15, 2], 1.26, 2.0, "hcp", "[Ar] 3d7 4s2"],
  [28, "Ni", "Nickel", 58.693, "transition-metal", 0x50d050, [2, 8, 16, 2], 1.24, 1.63, "fcc", "[Ar] 3d8 4s2"],
  [29, "Cu", "Copper", 63.546, "transition-metal", 0xc88033, [2, 8, 18, 1], 1.32, 1.4, "fcc", "[Ar] 3d10 4s1"],
  [30, "Zn", "Zinc", 65.38, "transition-metal", 0x7d80b0, [2, 8, 18, 2], 1.22, 1.39, "hcp", "[Ar] 3d10 4s2"],
  [31, "Ga", "Gallium", 69.723, "post-transition", 0xc28f8f, [2, 8, 18, 3], 1.22, 1.87, "molecular", "[Ar] 3d10 4s2 4p1"],
  [32, "Ge", "Germanium", 72.63, "metalloid", 0x668f8f, [2, 8, 18, 4], 1.2, 2.11, "diamond", "[Ar] 3d10 4s2 4p2"],
  [33, "As", "Arsenic", 74.922, "metalloid", 0xbd80e3, [2, 8, 18, 5], 1.19, 1.85, "molecular", "[Ar] 3d10 4s2 4p3"],
  [34, "Se", "Selenium", 78.971, "nonmetal", 0xffa100, [2, 8, 18, 6], 1.2, 1.9, "hcp", "[Ar] 3d10 4s2 4p4"],
  [35, "Br", "Bromine", 79.904, "halogen", 0xa62929, [2, 8, 18, 7], 1.2, 1.85, "molecular", "[Ar] 3d10 4s2 4p5"],
  [36, "Kr", "Krypton", 83.798, "noble-gas", 0x5cb8d1, [2, 8, 18, 8], 1.16, 2.02, "fcc", "[Ar] 3d10 4s2 4p6"],
  [37, "Rb", "Rubidium", 85.468, "alkali-metal", 0x702eb0, [2, 8, 18, 8, 1], 2.2, 3.03, "bcc", "[Kr] 5s1"],
  [38, "Sr", "Strontium", 87.62, "alkaline-earth", 0x00ff00, [2, 8, 18, 8, 2], 1.95, 2.49, "fcc", "[Kr] 5s2"],
  [39, "Y", "Yttrium", 88.906, "transition-metal", 0x94ffff, [2, 8, 18, 9, 2], 1.9, 2.32, "hcp", "[Kr] 4d1 5s2"],
  [40, "Zr", "Zirconium", 91.224, "transition-metal", 0x94e0e0, [2, 8, 18, 10, 2], 1.75, 2.23, "hcp", "[Kr] 4d2 5s2"],
  [41, "Nb", "Niobium", 92.906, "transition-metal", 0x73c2c9, [2, 8, 18, 12, 1], 1.64, 2.15, "bcc", "[Kr] 4d4 5s1"],
  [42, "Mo", "Molybdenum", 95.95, "transition-metal", 0x54b5b5, [2, 8, 18, 13, 1], 1.54, 2.1, "bcc", "[Kr] 4d5 5s1"],
  [43, "Tc", "Technetium", 98, "transition-metal", 0x3b9e9e, [2, 8, 18, 13, 2], 1.47, 2.05, "hcp", "[Kr] 4d5 5s2"],
  [44, "Ru", "Ruthenium", 101.07, "transition-metal", 0x248f8f, [2, 8, 18, 15, 1], 1.46, 2.05, "hcp", "[Kr] 4d7 5s1"],
  [45, "Rh", "Rhodium", 102.91, "transition-metal", 0x0a7d8c, [2, 8, 18, 16, 1], 1.42, 2.0, "fcc", "[Kr] 4d8 5s1"],
  [46, "Pd", "Palladium", 106.42, "transition-metal", 0x006985, [2, 8, 18, 18], 1.39, 1.63, "fcc", "[Kr] 4d10"],
  [47, "Ag", "Silver", 107.87, "transition-metal", 0xc0c0c0, [2, 8, 18, 18, 1], 1.45, 1.72, "fcc", "[Kr] 4d10 5s1"],
  [48, "Cd", "Cadmium", 112.41, "transition-metal", 0xffd98f, [2, 8, 18, 18, 2], 1.44, 1.58, "hcp", "[Kr] 4d10 5s2"],
  [49, "In", "Indium", 114.82, "post-transition", 0xa67573, [2, 8, 18, 18, 3], 1.42, 1.93, "fcc", "[Kr] 4d10 5s2 5p1"],
  [50, "Sn", "Tin", 118.71, "post-transition", 0x668080, [2, 8, 18, 18, 4], 1.39, 2.17, "diamond", "[Kr] 4d10 5s2 5p2"],
  [51, "Sb", "Antimony", 121.76, "metalloid", 0x9e63b5, [2, 8, 18, 18, 5], 1.39, 2.06, "molecular", "[Kr] 4d10 5s2 5p3"],
  [52, "Te", "Tellurium", 127.6, "metalloid", 0xd47a00, [2, 8, 18, 18, 6], 1.38, 2.06, "hcp", "[Kr] 4d10 5s2 5p4"],
  [53, "I", "Iodine", 126.9, "halogen", 0x940094, [2, 8, 18, 18, 7], 1.39, 1.98, "molecular", "[Kr] 4d10 5s2 5p5"],
  [54, "Xe", "Xenon", 131.29, "noble-gas", 0x429eb0, [2, 8, 18, 18, 8], 1.4, 2.16, "fcc", "[Kr] 4d10 5s2 5p6"],
  [55, "Cs", "Cesium", 132.91, "alkali-metal", 0x57178f, [2, 8, 18, 18, 8, 1], 2.44, 3.43, "bcc", "[Xe] 6s1"],
  [56, "Ba", "Barium", 137.33, "alkaline-earth", 0x00c900, [2, 8, 18, 18, 8, 2], 2.15, 2.68, "bcc", "[Xe] 6s2"],
  [57, "La", "Lanthanum", 138.91, "lanthanide", 0x70d4ff, [2, 8, 18, 18, 9, 2], 2.07, 2.43, "hcp", "[Xe] 5d1 6s2"],
  [58, "Ce", "Cerium", 140.12, "lanthanide", 0xffffc7, [2, 8, 18, 19, 9, 2], 2.04, 2.42, "fcc", "[Xe] 4f1 5d1 6s2"],
  [59, "Pr", "Praseodymium", 140.91, "lanthanide", 0xd9ffc7, [2, 8, 18, 21, 8, 2], 2.03, 2.4, "hcp", "[Xe] 4f3 6s2"],
  [60, "Nd", "Neodymium", 144.24, "lanthanide", 0xc7ffc7, [2, 8, 18, 22, 8, 2], 2.01, 2.39, "hcp", "[Xe] 4f4 6s2"],
  [61, "Pm", "Promethium", 145, "lanthanide", 0xa3ffc7, [2, 8, 18, 23, 8, 2], 1.99, 2.38, "hcp", "[Xe] 4f5 6s2"],
  [62, "Sm", "Samarium", 150.36, "lanthanide", 0x8fffc7, [2, 8, 18, 24, 8, 2], 1.98, 2.36, "hcp", "[Xe] 4f6 6s2"],
  [63, "Eu", "Europium", 151.96, "lanthanide", 0x61ffc7, [2, 8, 18, 25, 8, 2], 1.98, 2.35, "bcc", "[Xe] 4f7 6s2"],
  [64, "Gd", "Gadolinium", 157.25, "lanthanide", 0x45ffc7, [2, 8, 18, 25, 9, 2], 1.96, 2.34, "hcp", "[Xe] 4f7 5d1 6s2"],
  [65, "Tb", "Terbium", 158.93, "lanthanide", 0x30ffc7, [2, 8, 18, 27, 8, 2], 1.94, 2.33, "hcp", "[Xe] 4f9 6s2"],
  [66, "Dy", "Dysprosium", 162.5, "lanthanide", 0x1fffc7, [2, 8, 18, 28, 8, 2], 1.92, 2.31, "hcp", "[Xe] 4f10 6s2"],
  [67, "Ho", "Holmium", 164.93, "lanthanide", 0x00ff9c, [2, 8, 18, 29, 8, 2], 1.92, 2.3, "hcp", "[Xe] 4f11 6s2"],
  [68, "Er", "Erbium", 167.26, "lanthanide", 0x00e675, [2, 8, 18, 30, 8, 2], 1.89, 2.29, "hcp", "[Xe] 4f12 6s2"],
  [69, "Tm", "Thulium", 168.93, "lanthanide", 0x00d452, [2, 8, 18, 31, 8, 2], 1.9, 2.27, "hcp", "[Xe] 4f13 6s2"],
  [70, "Yb", "Ytterbium", 173.05, "lanthanide", 0x00bf38, [2, 8, 18, 32, 8, 2], 1.87, 2.26, "fcc", "[Xe] 4f14 6s2"],
  [71, "Lu", "Lutetium", 174.97, "lanthanide", 0x00ab24, [2, 8, 18, 32, 9, 2], 1.87, 2.24, "hcp", "[Xe] 4f14 5d1 6s2"],
  [72, "Hf", "Hafnium", 178.49, "transition-metal", 0x4dc2ff, [2, 8, 18, 32, 10, 2], 1.75, 2.23, "hcp", "[Xe] 4f14 5d2 6s2"],
  [73, "Ta", "Tantalum", 180.95, "transition-metal", 0x4da6ff, [2, 8, 18, 32, 11, 2], 1.7, 2.22, "bcc", "[Xe] 4f14 5d3 6s2"],
  [74, "W", "Tungsten", 183.84, "transition-metal", 0x2194d6, [2, 8, 18, 32, 12, 2], 1.62, 2.18, "bcc", "[Xe] 4f14 5d4 6s2"],
  [75, "Re", "Rhenium", 186.21, "transition-metal", 0x267dab, [2, 8, 18, 32, 13, 2], 1.51, 2.16, "hcp", "[Xe] 4f14 5d5 6s2"],
  [76, "Os", "Osmium", 190.23, "transition-metal", 0x266696, [2, 8, 18, 32, 14, 2], 1.44, 2.16, "hcp", "[Xe] 4f14 5d6 6s2"],
  [77, "Ir", "Iridium", 192.22, "transition-metal", 0x175487, [2, 8, 18, 32, 15, 2], 1.41, 2.13, "fcc", "[Xe] 4f14 5d7 6s2"],
  [78, "Pt", "Platinum", 195.08, "transition-metal", 0xd0d0e0, [2, 8, 18, 32, 17, 1], 1.36, 1.75, "fcc", "[Xe] 4f14 5d9 6s1"],
  [79, "Au", "Gold", 196.97, "transition-metal", 0xffd123, [2, 8, 18, 32, 18, 1], 1.36, 1.66, "fcc", "[Xe] 4f14 5d10 6s1"],
  [80, "Hg", "Mercury", 200.59, "transition-metal", 0xb8b8d0, [2, 8, 18, 32, 18, 2], 1.32, 1.55, "hcp", "[Xe] 4f14 5d10 6s2"],
  [81, "Tl", "Thallium", 204.38, "post-transition", 0xa6544d, [2, 8, 18, 32, 18, 3], 1.45, 1.96, "hcp", "[Xe] 4f14 5d10 6s2 6p1"],
  [82, "Pb", "Lead", 207.2, "post-transition", 0x575961, [2, 8, 18, 32, 18, 4], 1.46, 2.02, "fcc", "[Xe] 4f14 5d10 6s2 6p2"],
  [83, "Bi", "Bismuth", 208.98, "post-transition", 0x9e4fb5, [2, 8, 18, 32, 18, 5], 1.48, 2.07, "fcc", "[Xe] 4f14 5d10 6s2 6p3"],
  [84, "Po", "Polonium", 209, "post-transition", 0xab5c00, [2, 8, 18, 32, 18, 6], 1.4, 1.97, "fcc", "[Xe] 4f14 5d10 6s2 6p4"],
  [85, "At", "Astatine", 210, "metalloid", 0x754f45, [2, 8, 18, 32, 18, 7], 1.5, 2.02, "fcc", "[Xe] 4f14 5d10 6s2 6p5"],
  [86, "Rn", "Radon", 222, "noble-gas", 0x428296, [2, 8, 18, 32, 18, 8], 1.5, 2.2, "fcc", "[Xe] 4f14 5d10 6s2 6p6"],
  [87, "Fr", "Francium", 223, "alkali-metal", 0x420066, [2, 8, 18, 32, 18, 8, 1], 2.6, 3.48, "bcc", "[Rn] 7s1"],
  [88, "Ra", "Radium", 226, "alkaline-earth", 0x007d00, [2, 8, 18, 32, 18, 8, 2], 2.21, 2.83, "bcc", "[Rn] 7s2"],
  [89, "Ac", "Actinium", 227, "actinide", 0x70abfa, [2, 8, 18, 32, 18, 9, 2], 2.15, 2.47, "fcc", "[Rn] 6d1 7s2"],
  [90, "Th", "Thorium", 232.04, "actinide", 0x00baff, [2, 8, 18, 32, 18, 10, 2], 2.06, 2.45, "fcc", "[Rn] 6d2 7s2"],
  [91, "Pa", "Protactinium", 231.04, "actinide", 0x00a1ff, [2, 8, 18, 32, 20, 9, 2], 2.0, 2.43, "bcc", "[Rn] 5f2 6d1 7s2"],
  [92, "U", "Uranium", 238.03, "actinide", 0x008fff, [2, 8, 18, 32, 21, 9, 2], 1.96, 2.41, "bcc", "[Rn] 5f3 6d1 7s2"],
  [93, "Np", "Neptunium", 237, "actinide", 0x0080ff, [2, 8, 18, 32, 22, 9, 2], 1.9, 2.39, "bcc", "[Rn] 5f4 6d1 7s2"],
  [94, "Pu", "Plutonium", 244, "actinide", 0x006bff, [2, 8, 18, 32, 24, 8, 2], 1.87, 2.43, "fcc", "[Rn] 5f6 7s2"],
  [95, "Am", "Americium", 243, "actinide", 0x545cf2, [2, 8, 18, 32, 25, 8, 2], 1.8, 2.44, "hcp", "[Rn] 5f7 7s2"],
  [96, "Cm", "Curium", 247, "actinide", 0x785ce3, [2, 8, 18, 32, 25, 9, 2], 1.69, 2.45, "hcp", "[Rn] 5f7 6d1 7s2"],
  [97, "Bk", "Berkelium", 247, "actinide", 0x8a4fe3, [2, 8, 18, 32, 27, 8, 2], 1.68, 2.44, "hcp", "[Rn] 5f9 7s2"],
  [98, "Cf", "Californium", 251, "actinide", 0xa136d4, [2, 8, 18, 32, 28, 8, 2], 1.68, 2.45, "hcp", "[Rn] 5f10 7s2"],
  [99, "Es", "Einsteinium", 252, "actinide", 0xb31fd4, [2, 8, 18, 32, 29, 8, 2], 1.65, 2.45, "fcc", "[Rn] 5f11 7s2"],
  [100, "Fm", "Fermium", 257, "actinide", 0xb31fba, [2, 8, 18, 32, 30, 8, 2], 1.67, 2.45, "fcc", "[Rn] 5f12 7s2"],
  [101, "Md", "Mendelevium", 258, "actinide", 0xb30da6, [2, 8, 18, 32, 31, 8, 2], 1.73, 2.46, "fcc", "[Rn] 5f13 7s2"],
  [102, "No", "Nobelium", 259, "actinide", 0xbd0d87, [2, 8, 18, 32, 32, 8, 2], 1.76, 2.46, "fcc", "[Rn] 5f14 7s2"],
  [103, "Lr", "Lawrencium", 266, "actinide", 0xc70066, [2, 8, 18, 32, 32, 8, 3], 1.61, 2.46, "hcp", "[Rn] 5f14 7s2 7p1"],
  [104, "Rf", "Rutherfordium", 267, "transition-metal", 0xcc0059, [2, 8, 18, 32, 32, 10, 2], 1.57, 2.45, "hcp", "[Rn] 5f14 6d2 7s2"],
  [105, "Db", "Dubnium", 268, "transition-metal", 0xd1004f, [2, 8, 18, 32, 32, 11, 2], 1.49, 2.45, "bcc", "[Rn] 5f14 6d3 7s2"],
  [106, "Sg", "Seaborgium", 269, "transition-metal", 0xd90045, [2, 8, 18, 32, 32, 12, 2], 1.43, 2.45, "bcc", "[Rn] 5f14 6d4 7s2"],
  [107, "Bh", "Bohrium", 270, "transition-metal", 0xe00038, [2, 8, 18, 32, 32, 13, 2], 1.41, 2.45, "hcp", "[Rn] 5f14 6d5 7s2"],
  [108, "Hs", "Hassium", 277, "transition-metal", 0xe6002e, [2, 8, 18, 32, 32, 14, 2], 1.34, 2.45, "hcp", "[Rn] 5f14 6d6 7s2"],
  [109, "Mt", "Meitnerium", 278, "transition-metal", 0xeb0026, [2, 8, 18, 32, 32, 15, 2], 1.29, 2.45, "fcc", "[Rn] 5f14 6d7 7s2"],
  [110, "Ds", "Darmstadtium", 281, "transition-metal", 0xed0024, [2, 8, 18, 32, 32, 17, 1], 1.28, 2.45, "bcc", "[Rn] 5f14 6d9 7s1"],
  [111, "Rg", "Roentgenium", 282, "transition-metal", 0xef0022, [2, 8, 18, 32, 32, 18, 1], 1.21, 2.45, "bcc", "[Rn] 5f14 6d10 7s1"],
  [112, "Cn", "Copernicium", 285, "transition-metal", 0xf20020, [2, 8, 18, 32, 32, 18, 2], 1.22, 2.45, "hcp", "[Rn] 5f14 6d10 7s2"],
  [113, "Nh", "Nihonium", 286, "post-transition", 0xf4001e, [2, 8, 18, 32, 32, 18, 3], 1.36, 2.45, "hcp", "[Rn] 5f14 6d10 7s2 7p1"],
  [114, "Fl", "Flerovium", 289, "post-transition", 0xf6001c, [2, 8, 18, 32, 32, 18, 4], 1.43, 2.45, "fcc", "[Rn] 5f14 6d10 7s2 7p2"],
  [115, "Mc", "Moscovium", 290, "post-transition", 0xf8001a, [2, 8, 18, 32, 32, 18, 5], 1.62, 2.45, "fcc", "[Rn] 5f14 6d10 7s2 7p3"],
  [116, "Lv", "Livermorium", 293, "post-transition", 0xfa0018, [2, 8, 18, 32, 32, 18, 6], 1.75, 2.45, "fcc", "[Rn] 5f14 6d10 7s2 7p4"],
  [117, "Ts", "Tennessine", 294, "halogen", 0xfc0016, [2, 8, 18, 32, 32, 18, 7], 1.65, 2.45, "fcc", "[Rn] 5f14 6d10 7s2 7p5"],
  [118, "Og", "Oganesson", 294, "noble-gas", 0xfe0014, [2, 8, 18, 32, 32, 18, 8], 1.57, 2.45, "fcc", "[Rn] 5f14 6d10 7s2 7p6"],
];

export const PERIODIC_ELEMENTS: readonly ElementSpec[] = RAW_ELEMENTS.map(
  ([
    z,
    symbol,
    name,
    mass,
    category,
    cpkHex,
    shells,
    covalentRadius,
    vdwRadius,
    latticeType,
    electronConfig,
  ]) => ({
    z,
    symbol,
    name,
    mass,
    category,
    cpkHex,
    shells: [...shells],
    covalentRadius,
    vdwRadius,
    latticeType,
    electronConfig,
  })
);

const ELEMENT_BY_Z = new Map<number, ElementSpec>(
  PERIODIC_ELEMENTS.map((el) => [el.z, el])
);

const ELEMENT_BY_SYMBOL = new Map<string, ElementSpec>(
  PERIODIC_ELEMENTS.map((el) => [el.symbol.toLowerCase(), el])
);

const ELEMENT_BY_NAME = new Map<string, ElementSpec>(
  PERIODIC_ELEMENTS.map((el) => [el.name.toLowerCase(), el])
);

const ALTERNATE_NAMES: Record<string, string> = {
  aluminium: "aluminum",
  caesium: "cesium",
  wolfram: "tungsten",
  natrium: "sodium",
  kalium: "potassium",
  ferrum: "iron",
  cuprum: "copper",
  argentum: "silver",
  aurum: "gold",
  plumbum: "lead",
  hydrargyrum: "mercury",
  stannum: "tin",
};

const CHEMISTRY_CONTEXT_RE =
  /\b(atom(?:ic|s)?|element(?:s|al)?|orbital(?:s)?|bohr|valence|electron(?:s)?|proton(?:s)?|neutron(?:s)?|periodic\s+table|isotope(?:s)?|crystal|lattice|shell(?:s)?|quantum|configuration|subshell|hybridiz\w*)\b|ذرة|عنصر|مدار|إلكترون|جدول دوري/i;

export function getElementByZ(z: number): ElementSpec | undefined {
  return ELEMENT_BY_Z.get(Math.trunc(z));
}

export function getElementBySymbol(symbol: string): ElementSpec | undefined {
  return ELEMENT_BY_SYMBOL.get(symbol.trim().toLowerCase());
}

export function findElementInText(text: string): ElementSpec | null {
  if (!text || !text.trim()) return null;
  const trimmed = text.trim();

  // Direct symbol query when input is explicitly short like "Fe", "Au+", or "C"
  const directSym = getElementBySymbol(trimmed.replace(/[+\-\d]+$/g, ""));
  if (directSym && trimmed.length <= 4) {
    return directSym;
  }

  // Direct standalone element name (1-2 words, e.g., "Iron", "Carbon-14", "Gold element")
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length <= 2) {
    const lowerShort = trimmed.toLowerCase();
    for (const [alt, canonical] of Object.entries(ALTERNATE_NAMES)) {
      if (new RegExp(`\\b${alt}\\b`, "i").test(lowerShort)) {
        const el = ELEMENT_BY_NAME.get(canonical);
        if (el) return el;
      }
    }
    for (const el of PERIODIC_ELEMENTS) {
      if (new RegExp(`\\b${el.name.toLowerCase()}\\b`, "i").test(lowerShort)) {
        return el;
      }
    }
  }

  // Explicit "atomic number N" match
  const zMatch = /\batomic\s+number\s*[:#=]?\s*(\d{1,3})\b/i.exec(trimmed);
  if (zMatch) {
    const el = getElementByZ(Number(zMatch[1]));
    if (el) return el;
  }

  // Explicit chemistry symbol context (e.g. "Fe atom", "Na+ crystal", "C orbital", "element Fe")
  const ctxSymMatch =
    /\b(?:([A-Z][a-z]?)(?:\d*[+-])?\s+(?:atom|element|orbital|ion|lattice|crystal|shell)|(?:element|atom|orbital)\s+([A-Z][a-z]?))\b/.exec(
      trimmed
    );
  if (ctxSymMatch) {
    const sym = ctxSymMatch[1] || ctxSymMatch[2];
    const el = sym ? getElementBySymbol(sym) : undefined;
    if (el) return el;
  }

  // Longer text must have chemistry/atomic context so clinical electrolyte/oxygen mentions
  // (e.g. "sodium reabsorption in kidney" or "oxygen delivery in heart") keep their organ 3D GLB.
  if (!CHEMISTRY_CONTEXT_RE.test(trimmed)) {
    return null;
  }

  const lower = trimmed.toLowerCase();
  for (const [alt, canonical] of Object.entries(ALTERNATE_NAMES)) {
    if (new RegExp(`\\b${alt}\\b`, "i").test(lower)) {
      const el = ELEMENT_BY_NAME.get(canonical);
      if (el) return el;
    }
  }

  for (const el of PERIODIC_ELEMENTS) {
    if (new RegExp(`\\b${el.name.toLowerCase()}\\b`, "i").test(lower)) {
      return el;
    }
  }

  return null;
}

export function computeMolecularFormulaAndMass(elements: string[]): {
  formula: string;
  molarMass: number;
} {
  const counts = new Map<string, number>();
  let totalMass = 0;

  for (const rawSym of elements) {
    const spec = getElementBySymbol(rawSym);
    const sym = spec?.symbol || rawSym.trim() || "C";
    counts.set(sym, (counts.get(sym) || 0) + 1);
    totalMass += spec?.mass ?? 12.011;
  }

  const keys = Array.from(counts.keys());
  const hasCarbon = counts.has("C");
  keys.sort((a, b) => {
    if (hasCarbon) {
      if (a === "C") return -1;
      if (b === "C") return 1;
      if (a === "H") return -1;
      if (b === "H") return 1;
    }
    return a.localeCompare(b);
  });

  const formula = keys
    .map((k) => {
      const n = counts.get(k) || 1;
      return n > 1 ? `${k}${n}` : k;
    })
    .join("");

  return {
    formula,
    molarMass: Number(totalMass.toFixed(2)),
  };
}
