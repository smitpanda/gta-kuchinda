/**
 * Official Kuchinda Blueprint Overlay (Sambalpur, Odisha, PIN 768222)
 * Encodes locked adjacency pairs, named river bridges, Broken Jhulen Pole / Jhulenpool,
 * named ponds (Tali Bundh, Market Bandh 2, Tal Band, Mouli Band), open zones,
 * Gountiya Gali, and blueprint landmarks from the updated reference maps.
 */

export const BLUEPRINT_RIVERS = [
  {
    id: 'kharla_nadi',
    name: 'Kharla Nadi',
    width: 24,
    points: [
      [-430, 145],
      [-375, 78],
      [-340, 35], // Passes directly under SATKAMA BRIDGE (-362..-318, z=35)
      [-285, -35],
      [-210, -145],
      [-95, -245],
      [35, -305],
      [140, -322], // Passes directly under SAIDA BRIDGE (118..162, z=-322)
      [255, -295],
      [345, -225],
    ],
  },
  {
    id: 'veln_river_bhaden',
    name: 'Veln River / Bhaden Nadi',
    width: 26,
    points: [
      [-320, 345],
      [-215, 315],
      [-115, 298],
      [-28, 286], // Passes directly under BROKEN JHULEN POLE / JHULENPOOL
      [68, 274],
      [175, 262],
      [270, 255], // Passes directly under KUCHINDA BRIDGE (245..295, z=255)
      [375, 240],
      [485, 205],
    ],
  },
];

export const BROKEN_JHULEN_POLE = {
  id: 'broken_jhulen_pole_bp',
  name: 'Broken Jhulen Pole / Jhulenpool',
  zone: 'Jhulenpool • Veln River (near RRC-cum DSC-PEO / Canara Bank / Pillar School)',
  coords: { x: -28, z: 254 },
  endCoords: { x: -28, z: 318 },
  width: 9,
  isDamaged: true,
};

export const BLUEPRINT_BRIDGES = [
  {
    id: 'kuchinda_bridge',
    name: 'KUCHINDA BRIDGE',
    subtitle: 'Eastern Highway • Veln River',
    x1: 270,
    z1: 228,
    x2: 270,
    z2: 282,
    width: 14,
  },
  {
    id: 'saida_bridge',
    name: 'SAIDA BRIDGE',
    subtitle: 'North Corridor • Kharla Nadi',
    x1: 140,
    z1: -348,
    x2: 140,
    z2: -296,
    width: 12,
  },
  {
    id: 'satkama_bridge',
    name: 'SATKAMA BRIDGE',
    subtitle: 'West Corridor • Kharla Nadi',
    x1: -366,
    z1: 35,
    x2: -314,
    z2: 35,
    width: 12,
  },
];

export const BLUEPRINT_PONDS = [
  { id: 'tali_bundh', name: 'Tali Bundh', x: -245, z: -48, radius: 19 },
  { id: 'market_bandh_2', name: 'Market Bandh 2', x: -215, z: 95, radius: 22 },
  { id: 'tal_band', name: 'Tal Band', x: -262, z: 162, radius: 15 },
  { id: 'mouli_band', name: 'Mouli Band', x: -285, z: 248, radius: 18 },
];

export const BLUEPRINT_ZONES = [
  { id: 'nac_park', name: 'NAC Park', x: -48, z: 125, radius: 24, color: 0x2e7d32 },
  { id: 'college_field_kuchinda', name: 'College Field Kuchinda', x: 142, z: 112, radius: 34, color: 0x8d824b },
  { id: 'kuchinda_kaju_bair', name: 'Kuchinda Kaju Bair', x: 118, z: 168, radius: 22, color: 0x3b7a3d },
];

export const LOCKED_ADJACENCY_GROUPS = [
  // Pair 1 (Mandatory Delivery Hub) handled natively in buildAnnapurnaHub & buildBindalTyres:
  //   Shri Annapurna Sweets & Snacks (left) | Bindal Tyres & Lubricants (right)

  // Pair 2: Hotel Royal Galaxy directly next to A1 Interior (along Deogarh Rd frontage)
  {
    id: 'pair_royal_galaxy_a1',
    note: 'Hotel Royal Galaxy directly next to A1 Interior',
    items: [
      { id: 'bp_hotel_royal_galaxy', name: 'Hotel Royal Galaxy', type: 'hotel', x: -72, z: 258, w: 12, d: 9, h: 10.5 },
      { id: 'bp_a1_interior', name: 'A1 Interior', type: 'interior_business', x: -58, z: 258, w: 10, d: 8.5, h: 6.8 },
    ],
  },

  // Pair 3: Sub-Collector Office directly across the road (opposite) from Sub Divisional Hospital Kuchinda
  {
    id: 'pair_subcollector_hospital',
    note: 'Sub-Collector Office directly opposite Sub Divisional Hospital Kuchinda',
    items: [
      { id: 'bp_sub_divisional_hospital', name: 'Sub Divisional Hospital Kuchinda', type: 'hospital', x: -5, z: 92, w: 14, d: 9.5, h: 8.8 },
      { id: 'bp_sub_collector_office', name: 'Sub-Collector Office', type: 'govt_office', x: -5, z: 120, w: 13.5, d: 9, h: 8.2 },
    ],
  },

  // Pair 4: Chandan Cycle directly next to Asian Paints (Home Decor) on Kuchinda–Bonaigarh Rd
  {
    id: 'pair_chandan_asian_paints',
    note: 'Chandan Cycle directly next to Asian Paints (Home Decor)',
    items: [
      { id: 'bp_chandan_cycle', name: 'Chandan Cycle', type: 'retail', x: 54, z: -30, w: 8.5, d: 7, h: 4.8 },
      { id: 'bp_asian_paints', name: 'Asian Paints (Home Decor)', type: 'hardware', x: 66, z: -30, w: 9, d: 7, h: 5.2 },
    ],
  },
];

export const BLUEPRINT_EXTRA_LANDMARKS = [
  { id: 'bp_new_bus_stand', name: 'New Bus Stand, Kuchinda', type: 'transit_hub', x: 242, z: -38 },
  { id: 'bp_ekalavya_school', name: 'Ekalavya Model Residential School', type: 'college', x: 325, z: 36 },
  { id: 'bp_balaji_hero', name: 'Shree Balaji Automobiles Hero', type: 'auto_parts', x: 185, z: -34 },
  { id: 'bp_siddhivinayak_books', name: 'Siddhivinayak Pustak Bhandar', type: 'retail', x: 215, z: 16 },
  { id: 'bp_lic_office', name: 'LIC Office Kuchinda', type: 'govt_office', x: 118, z: 22 },
  { id: 'bp_jay_maa_tvs', name: 'Jay Maa TVS', type: 'auto_parts', x: -32, z: -145 },
  { id: 'bp_hp_corp', name: 'Hindustan Petroleum Corp Ltd', type: 'petrol_pump', x: -32, z: -108 },
  { id: 'bp_new_gupta_jewellers', name: 'New Gupta Jewellers', type: 'jewellery', x: -148, z: -26 },
  { id: 'bp_govt_boys_school', name: 'Government Boys High School', type: 'college', x: -12, z: 162 },
  { id: 'bp_maa_kaali_mandir', name: 'Maa Kaali Mandir', type: 'landmark', x: -142, z: 102 },
  { id: 'bp_shree_krishna_honda', name: 'Shree Krishna Honda', type: 'auto_parts', x: -104, z: 196 },
  { id: 'bp_hotel_delux', name: 'Hotel Delux', type: 'restaurant', x: -112, z: 245 },
  { id: 'bp_pramin_electronics', name: 'Pramin Electronics', type: 'electronics', x: 82, z: 48 },
  { id: 'bp_narayan_seeds', name: 'Narayan Seeds & Pesticides', type: 'general_store', x: 132, z: -32 },
  { id: 'bp_veer_birsa_munda_chowk', name: 'Veer Birsa Munda Chowk', type: 'chowk_signal', x: 345, z: 168 },
  { id: 'bp_pc_world', name: 'PC World', type: 'electronics', x: -46, z: 198 },
  { id: 'bp_pillar_school', name: 'Pillar International School', type: 'college', x: 46, z: 242 },
  { id: 'bp_rrc_dsc_peo', name: 'RRC-cum DSC-PEO, KUCHINDA', type: 'govt_office', x: 18, z: 266 },
  { id: 'bp_ayushman_mandir', name: 'Ayushman Arogya Mandir', type: 'hospital', x: 195, z: 218 },
];

export const GOUNTIYA_GALI = {
  id: 'gountiya_gali',
  name: 'Gountiya Gali (Narrow Lane)',
  x1: -115,
  z1: 145,
  x2: -32,
  z2: 148,
  width: 4.4,
  allowLargeCars: false,
};
