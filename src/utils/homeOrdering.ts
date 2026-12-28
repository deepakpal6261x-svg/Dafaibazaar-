import type { Product, ShopCategory } from '../types';

export type HomeCardKind = 'shop' | 'service' | 'vehicle';

export interface HomeOrderableInput {
  kind: HomeCardKind;
  id: string;
  textHi?: string;
  textEn?: string;
}

/**
 * Exact 1-to-6 Home Screen priority ordering for DafaiBazaar:
 * 1. Food & drinks (खाने-पीने की चीज़ें, किराना/पेय पदार्थ)
 * 2. Clothes & footwear (कपड़े और चप्पल/जूते)
 * 3. Medical & doctor (मेडिकल स्टोर और डॉक्टर/स्वास्थ्य)
 * 4. Mobile, mechanic/mistri, labour & books/stationery (मोबाइल, मिस्त्री, मज़दूर और कॉपी-किताब/बुक)
 * 5. Vehicles, delivery man & rider (गाड़ियाँ, डिलीवरी मैन और राइडर)
 * 6. All remaining shops & services (बाकी सभी बची हुई दुकानें और सेवाएं)
 */
const EXPLICIT_HOME_ORDER: Record<string, [number, number]> = {
  // 1. Food, drinks, kirana & related
  'shop:kirana': [1, 1],
  'shop:vegetables_fruits': [1, 2],
  'shop:sweets_bakery': [1, 3],
  'shop:street_food': [1, 4],
  'shop:khana_peena_hotel': [1, 5],
  'shop:milk_dairy': [1, 6],
  'shop:fish_meat': [1, 7],
  'shop:ice_cream_shop': [1, 8],
  'shop:water_filter_seller': [1, 9],
  'shop:paan_shop': [1, 10],
  'service:wedding_cook': [1, 11],

  // 2. Clothes & footwear
  'shop:clothing': [2, 1],
  'shop:footwear': [2, 2],

  // 3. Medical & doctor
  'shop:medical_store': [3, 1],
  'service:doctor': [3, 2],

  // 4. Mobile, mechanic/mistri, labour & books/stationery
  'shop:mobile_electronics': [4, 1],
  'service:mechanic': [4, 2],
  'service:labour': [4, 3],
  'service:catering_labour': [4, 4],
  'shop:books_stationery': [4, 5],

  // 5. Vehicles, delivery man & rider
  'vehicle:home_rider': [5, 1],
  'vehicle:home_delivery_partner': [5, 2],
  'service:thela_delivery': [5, 3],
  'service:thela_rental': [5, 4],
  'shop:auto_parts': [5, 5],
  'shop:bike_showroom': [5, 6],

  // 6. All remaining shops & services
  'shop:cosmetics_shringar': [6, 1],
  'shop:all_beauty_parlour_shop': [6, 2],
  'shop:all_csc_center_shop': [6, 3],
  'service:boys_salon': [6, 4],
  'shop:furniture_hardware': [6, 5],
  'shop:electrical_goods': [6, 6],
  'shop:cement_shop': [6, 7],
  'shop:brick_kiln_shop': [6, 8],
  'shop:builders_construction': [6, 9],
  'shop:jewellery': [6, 10],
  'shop:utensils_homeware': [6, 11],
  'shop:clay_pot_seller': [6, 12],
  'shop:toys': [6, 13],
  'shop:farming_seeds': [6, 14],
  'shop:cattle_feed_shop': [6, 15],
  'service:tuition_teacher': [6, 16],
  'service:lawyer': [6, 17],
  'service:wedding_tent_house': [6, 18],
  'service:goat_herder': [6, 19],
  'service:cow_herder': [6, 20],
  'service:jcb_machine': [6, 21],
  'service:borewell_machine': [6, 22],
  'service:other_provider': [6, 23],
};

const GROUP_1_FOOD_KEYWORDS = [
  'किराना',
  'राशन',
  'खाना',
  'पीना',
  'नाश्ता',
  'मिठाई',
  'समोसा',
  'चाट',
  'होटल',
  'ढाबा',
  'रेस्टोरेंट',
  'दूध',
  'डेयरी',
  'सब्ज़ी',
  'सब्जी',
  'फल',
  'माँसाहार',
  'मांसाहार',
  'मछली',
  'मुर्गा',
  'अंडा',
  'मटन',
  'बिरयानी',
  'बेकरी',
  'केक',
  'आइसक्रीम',
  'पानी',
  'पेय',
  'जूस',
  'चाय',
  'कॉफी',
  'पान',
  'हलवाई',
  'भोजन',
  'स्ट्रीट फ़ूड',
  'स्ट्रीट फूड',
  'kirana',
  'ration',
  'grocery',
  'groceries',
  'food',
  'snack',
  'sweet',
  'bakery',
  'cake',
  'hotel',
  'restaurant',
  'dhaba',
  'dining',
  'meal',
  'biryani',
  'chaat',
  'samosa',
  'milk',
  'dairy',
  'vegetable',
  'fruit',
  'meat',
  'fish',
  'chicken',
  'egg',
  'mutton',
  'non-veg',
  'nonveg',
  'ice cream',
  'icecream',
  'water',
  'drink',
  'beverage',
  'juice',
  'tea',
  'chai',
  'coffee',
  'paan',
  'cook',
  'halwai',
];

const GROUP_2_CLOTHING_FOOTWEAR_KEYWORDS = [
  'कपड़',
  'वस्त्र',
  'साड़ी',
  'सूट',
  'कुर्ता',
  'रेडीमेड',
  'टेलर',
  'दरजी',
  'जूत',
  'चप्पल',
  'सैंडल',
  'जूती',
  'फुटवियर',
  'cloth',
  'clothing',
  'garment',
  'apparel',
  'saree',
  'tailor',
  'footwear',
  'shoe',
  'slipper',
  'sandal',
  'chappal',
];

const GROUP_3_MEDICAL_DOCTOR_KEYWORDS = [
  'मेडिकल',
  'दवा',
  'दवाई',
  'फ़ार्मेसी',
  'फार्मेसी',
  'केमिस्ट',
  'डॉक्टर',
  'डाक्टर',
  'क्लिनिक',
  'अस्पताल',
  'स्वास्थ्य',
  'लैब',
  'पैथोलॉजी',
  'इलाज',
  'medical',
  'medicine',
  'pharmacy',
  'chemist',
  'doctor',
  'clinic',
  'hospital',
  'health',
  'healthcare',
  'physician',
  'pathology',
  'diagnostic',
];

const GROUP_4_MOBILE_MISTRI_LABOUR_BOOKS_KEYWORDS = [
  'मोबाइल',
  'स्मार्टफोन',
  'फ़ोन',
  'फोन',
  'मिस्त्री',
  'मैकेनिक',
  'मरम्मत',
  'रिपेयर',
  'मज़दूर',
  'मजदूर',
  'लेबर',
  'राजमिस्त्री',
  'कॉपी',
  'किताब',
  'बुक',
  'स्टेशनरी',
  'पुस्तक',
  'mobile',
  'smartphone',
  'mechanic',
  'mistri',
  'repair',
  'technician',
  'labour',
  'labor',
  'worker',
  'mason',
  'book',
  'notebook',
  'stationery',
];

const GROUP_5_VEHICLE_DELIVERY_RIDER_KEYWORDS = [
  'गाड़ी',
  'गाड़िय',
  'वाहन',
  'राइडर',
  'डिलीवरी',
  'ड्राइवर',
  'सवारी',
  'बाइक',
  'स्कूटी',
  'ऑटो',
  'कार',
  'जीप',
  'टैक्सी',
  'बस',
  'बोलेरो',
  'टोटो',
  'ट्रैक्टर',
  'पिकअप',
  'ट्रक',
  'रिक्शा',
  'ठेला',
  'साइकिल',
  'ट्राइसाइकिल',
  'पार्सल',
  'ट्रांसपोर्ट',
  'vehicle',
  'rider',
  'delivery',
  'driver',
  'transport',
  'bike',
  'scooty',
  'auto',
  'car',
  'jeep',
  'taxi',
  'cab',
  'bus',
  'bolero',
  'toto',
  'tractor',
  'pickup',
  'truck',
  'rickshaw',
  'thela',
  'handcart',
  'cycle',
  'tricycle',
  'parcel',
  'courier',
];

function containsAnyKeyword(haystack: string, keywords: string[]): boolean {
  for (const kw of keywords) {
    if (haystack.includes(kw)) return true;
  }
  return false;
}

/**
 * Classifies any shop category, local service, or vehicle/delivery/rider card
 * into its exact [group (1..6), subOrder] rank for the Home Page.
 * Supports both Hindi & English names/descriptions for built-in and custom entries.
 */
export function getHomeOrderRank(item: HomeOrderableInput): [number, number] {
  const exact = EXPLICIT_HOME_ORDER[`${item.kind}:${item.id}`];
  if (exact) return exact;

  if (item.kind === 'vehicle') {
    return [5, 500];
  }

  const haystack = `${item.id} ${item.textHi || ''} ${item.textEn || ''}`.toLowerCase();

  if (containsAnyKeyword(haystack, GROUP_1_FOOD_KEYWORDS)) return [1, 500];
  if (containsAnyKeyword(haystack, GROUP_2_CLOTHING_FOOTWEAR_KEYWORDS)) return [2, 500];
  if (containsAnyKeyword(haystack, GROUP_3_MEDICAL_DOCTOR_KEYWORDS)) return [3, 500];
  if (containsAnyKeyword(haystack, GROUP_4_MOBILE_MISTRI_LABOUR_BOOKS_KEYWORDS)) return [4, 500];
  if (containsAnyKeyword(haystack, GROUP_5_VEHICLE_DELIVERY_RIDER_KEYWORDS)) return [5, 500];

  return [6, 500];
}

export function compareHomeOrderRank(a: HomeOrderableInput, b: HomeOrderableInput): number {
  const [groupA, subA] = getHomeOrderRank(a);
  const [groupB, subB] = getHomeOrderRank(b);
  if (groupA !== groupB) return groupA - groupB;
  if (subA !== subB) return subA - subB;
  return 0;
}

export function getProductHomeOrderGroup(
  product: Product,
  categoryMap: Map<string, ShopCategory>
): number {
  const cat = product.categoryId ? categoryMap.get(product.categoryId) : undefined;
  const [group] = getHomeOrderRank({
    kind: 'shop',
    id: product.categoryId || '',
    textHi: `${cat?.nameHi || ''} ${product.name || ''} ${product.description || ''}`,
    textEn: `${cat?.nameEn || ''} ${product.name || ''} ${product.description || ''}`,
  });
  return group;
}
