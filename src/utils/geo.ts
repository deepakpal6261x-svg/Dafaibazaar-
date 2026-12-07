import type { Language } from '../types';

export interface GeoPoint {
  lat: number;
  lng: number;
}

// Default center coordinates for Indian districts (100% free offline fallback — zero paid Maps API needed)
export const DISTRICT_COORDS: Record<string, GeoPoint> = {
  'लखनऊ': { lat: 26.8467, lng: 80.9462 },
  'मोहनलालगंज': { lat: 26.6881, lng: 80.9856 },
  'रामपुर': { lat: 26.6945, lng: 80.9924 },
  'गोसाईंगंज': { lat: 26.7654, lng: 81.1192 },
  'वाराणसी': { lat: 25.3176, lng: 82.9739 },
  'प्रयागराज': { lat: 25.4358, lng: 81.8463 },
  'कानपुर नगर': { lat: 26.4499, lng: 80.3319 },
  'कानपुर देहात': { lat: 26.4041, lng: 79.9565 },
  'गोरखपुर': { lat: 26.7606, lng: 83.3732 },
  'अयोध्या': { lat: 26.7922, lng: 82.1998 },
  'आगरा': { lat: 27.1767, lng: 78.0081 },
  'मेरठ': { lat: 28.9845, lng: 77.7064 },
  'बरेली': { lat: 28.367, lng: 79.4304 },
  'जौनपुर': { lat: 25.7464, lng: 82.6837 },
  'आजमगढ़': { lat: 26.0739, lng: 83.1859 },
  'गाज़ीपुर': { lat: 25.5878, lng: 83.5783 },
  'बलिया': { lat: 25.7582, lng: 84.1487 },
  'मऊ': { lat: 25.9417, lng: 83.5611 },
  'देवरिया': { lat: 26.5024, lng: 83.7791 },
  'कुशीनगर': { lat: 26.7405, lng: 83.8889 },
  'बस्ती': { lat: 26.814, lng: 82.763 },
  'सुल्तानपुर': { lat: 26.2648, lng: 82.0727 },
  'प्रतापगढ़': { lat: 25.8973, lng: 81.945 },
  'रायबरेली': { lat: 26.2345, lng: 81.2409 },
  'उन्नाव': { lat: 26.5393, lng: 80.4878 },
  'बाराबंकी': { lat: 26.924, lng: 81.1859 },
  'सीतापुर': { lat: 27.568, lng: 80.679 },
  'हरदोई': { lat: 27.3944, lng: 80.1312 },
  'मिर्ज़ापुर': { lat: 25.1337, lng: 82.5644 },
  'सोनभद्र': { lat: 24.685, lng: 83.0684 },
  'चंदौली': { lat: 25.2577, lng: 83.2683 },
  'भदोही': { lat: 25.3947, lng: 82.5707 },
  'पटना': { lat: 25.5941, lng: 85.1376 },
  'गया': { lat: 24.7914, lng: 85.0002 },
  'मुजफ्फरपुर': { lat: 26.1197, lng: 85.391 },
  'भागलपुर': { lat: 25.2425, lng: 86.9842 },
  'दरभंगा': { lat: 26.1542, lng: 85.8918 },
  'पूर्णिया': { lat: 25.7771, lng: 87.4753 },
  'सारण (छपरा)': { lat: 25.781, lng: 84.7499 },
  'सीवान': { lat: 26.2196, lng: 84.3566 },
  'गोपालगंज': { lat: 26.4685, lng: 84.4426 },
  'भोजपुर (आरा)': { lat: 25.556, lng: 84.6644 },
  'बक्सर': { lat: 25.5647, lng: 83.9777 },
  'रोहतास': { lat: 24.9488, lng: 84.0161 },
  'समस्तीपुर': { lat: 25.8629, lng: 85.781 },
  'भोपाल': { lat: 23.2599, lng: 77.4126 },
  'इंदौर': { lat: 22.7196, lng: 75.8577 },
  'जबलपुर': { lat: 23.1815, lng: 79.9864 },
  'ग्वालियर': { lat: 26.2183, lng: 78.1828 },
  'उज्जैन': { lat: 23.1765, lng: 75.7885 },
  'रीवा': { lat: 24.5362, lng: 81.3037 },
  'सतना': { lat: 24.6005, lng: 80.8322 },
  'जयपुर': { lat: 26.9124, lng: 75.7873 },
  'जोधपुर': { lat: 26.2389, lng: 73.0243 },
  'उदयपुर': { lat: 24.5854, lng: 73.7125 },
  'कोटा': { lat: 25.2138, lng: 75.8648 },
  'मुंबई': { lat: 19.076, lng: 72.8777 },
  'पुणे': { lat: 18.5204, lng: 73.8567 },
  'नागपुर': { lat: 21.1458, lng: 79.0882 },
  'रांची': { lat: 23.3441, lng: 85.3096 },
  'धनबाद': { lat: 23.7957, lng: 86.4304 },
  'रायपुर': { lat: 21.2514, lng: 81.6296 },
  'बिलासपुर': { lat: 22.0797, lng: 82.1409 },
  'देहरादून': { lat: 30.3165, lng: 78.0322 },
  'हरिद्वार': { lat: 29.9457, lng: 78.1642 },
  'नई दिल्ली': { lat: 28.6139, lng: 77.209 },
  'गुरुग्राम': { lat: 28.4595, lng: 77.0266 },
  'फरीदाबाद': { lat: 28.4089, lng: 77.3178 },
  'अमृतसर': { lat: 31.634, lng: 74.8723 },
  'लुधियाना': { lat: 30.901, lng: 75.8573 },
  'अहमदाबाद': { lat: 23.0225, lng: 72.5714 },
  'सूरत': { lat: 21.1702, lng: 72.8311 },
  'कोलकाता': { lat: 22.5726, lng: 88.3639 },
  'बेंगलुरु': { lat: 12.9716, lng: 77.5946 },
  'बेंगलुरु शहरी': { lat: 12.9716, lng: 77.5946 },
  'चेन्नई': { lat: 13.0827, lng: 80.2707 },
  'हैदराबाद': { lat: 17.385, lng: 78.4867 },
};

const STATE_CENTER_COORDS: Record<string, GeoPoint> = {
  'उत्तर प्रदेश': { lat: 26.8467, lng: 80.9462 },
  'बिहार': { lat: 25.5941, lng: 85.1376 },
  'मध्य प्रदेश': { lat: 23.2599, lng: 77.4126 },
  'राजस्थान': { lat: 26.9124, lng: 75.7873 },
  'महाराष्ट्र': { lat: 19.076, lng: 72.8777 },
  'झारखंड': { lat: 23.3441, lng: 85.3096 },
  'छत्तीसगढ़': { lat: 21.2514, lng: 81.6296 },
  'उत्तराखंड': { lat: 30.3165, lng: 78.0322 },
  'हरियाणा': { lat: 28.4595, lng: 77.0266 },
  'पंजाब': { lat: 30.901, lng: 75.8573 },
  'गुजरात': { lat: 23.0225, lng: 72.5714 },
  'पश्चिम बंगाल': { lat: 22.5726, lng: 88.3639 },
  'दिल्ली': { lat: 28.6139, lng: 77.209 },
  'हिमाचल प्रदेश': { lat: 31.1048, lng: 77.1734 },
  'ओडिशा': { lat: 20.2961, lng: 85.8245 },
  'असम': { lat: 26.1445, lng: 91.7362 },
  'तेलंगाना': { lat: 17.385, lng: 78.4867 },
  'आंध्र प्रदेश': { lat: 16.5062, lng: 80.648 },
  'तमिलनाडु': { lat: 13.0827, lng: 80.2707 },
  'कर्नाटक': { lat: 12.9716, lng: 77.5946 },
  'केरल': { lat: 9.9312, lng: 76.2673 },
  'जम्मू और कश्मीर': { lat: 32.7266, lng: 74.857 },
  'गोवा': { lat: 15.4909, lng: 73.8278 },
};

export const DEFAULT_INDIA_CENTER: GeoPoint = { lat: 26.6945, lng: 80.9924 };

/**
 * Great-circle Haversine distance in kilometers between two lat/lng coordinates.
 * 100% local math — zero external API calls or billing.
 */
export function haversineDistanceKm(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371; // Earth radius in km
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Math.round(R * c * 10) / 10;
}

function deterministicLocalOffset(seed: string): { dLat: number; dLng: number } {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const latStep = ((Math.abs(hash) % 40) - 20) * 0.0012; // ~±2.5 km
  const lngStep = ((Math.abs(hash >> 6) % 40) - 20) * 0.0012;
  return { dLat: latStep, dLng: lngStep };
}

export function resolveAddressPoint(address?: {
  lat?: number;
  lng?: number;
  state?: string;
  village?: string;
  city?: string;
  district?: string;
  pincode?: string;
}): GeoPoint | null {
  if (!address) return null;
  if (
    typeof address.lat === 'number' &&
    typeof address.lng === 'number' &&
    Number.isFinite(address.lat) &&
    Number.isFinite(address.lng)
  ) {
    return { lat: address.lat, lng: address.lng };
  }
  const keys = [address.village, address.city, address.district].filter(Boolean) as string[];
  for (const k of keys) {
    const trimmed = k.trim();
    if (DISTRICT_COORDS[trimmed]) {
      const base = DISTRICT_COORDS[trimmed];
      const off = address.village && address.village !== trimmed
        ? deterministicLocalOffset(`${trimmed}_${address.village}_${address.pincode || ''}`)
        : { dLat: 0, dLng: 0 };
      return { lat: Number((base.lat + off.dLat).toFixed(5)), lng: Number((base.lng + off.dLng).toFixed(5)) };
    }
    const basePart = trimmed.split('(')[0].trim();
    if (DISTRICT_COORDS[basePart]) {
      const base = DISTRICT_COORDS[basePart];
      const off = deterministicLocalOffset(`${trimmed}_${address.village || ''}_${address.pincode || ''}`);
      return { lat: Number((base.lat + off.dLat).toFixed(5)), lng: Number((base.lng + off.dLng).toFixed(5)) };
    }
  }
  if (address.state) {
    const stPrefix = address.state.split('(')[0].trim();
    const statePt = STATE_CENTER_COORDS[stPrefix];
    if (statePt) {
      const off = deterministicLocalOffset(
        `${address.district || ''}_${address.village || ''}_${address.pincode || ''}`
      );
      return { lat: Number((statePt.lat + off.dLat).toFixed(5)), lng: Number((statePt.lng + off.dLng).toFixed(5)) };
    }
  }
  return DEFAULT_INDIA_CENTER;
}

export function formatDistanceLabel(km: number | null, lang: Language): string {
  if (km === null || !Number.isFinite(km)) return '';
  const isIndic = lang !== 'en';
  if (km < 0.2) {
    return isIndic ? '0.2 किमी से कम दूर' : '< 0.2 km away';
  }
  return isIndic ? `${km.toFixed(1)} किमी दूर` : `${km.toFixed(1)} km away`;
}

export function formatHomeDistanceLabel(km: number | null, lang: Language): string {
  if (km === null || !Number.isFinite(km)) return '';
  const isIndic = lang !== 'en';
  if (km < 0.2) {
    return isIndic ? 'आपके घर से 0.2 किमी से कम दूर' : '< 0.2 km from your home';
  }
  return isIndic ? `आपके घर से ${km.toFixed(1)} किमी दूर` : `${km.toFixed(1)} km from your home`;
}

export interface ReverseGeocodedAddress {
  state: string;
  district: string;
  village: string;
  pincode: string;
  landmark: string;
}

const ENGLISH_TO_HINDI_DISTRICTS: Record<string, string> = {
  lucknow: 'लखनऊ',
  varanasi: 'वाराणसी',
  banaras: 'वाराणसी',
  prayagraj: 'प्रयागराज',
  allahabad: 'प्रयागराज',
  kanpur: 'कानपुर नगर',
  'kanpur nagar': 'कानपुर नगर',
  'kanpur dehat': 'कानपुर देहात',
  gorakhpur: 'गोरखपुर',
  ayodhya: 'अयोध्या',
  faizabad: 'अयोध्या',
  agra: 'आगरा',
  meerut: 'मेरठ',
  bareilly: 'बरेली',
  jaunpur: 'जौनपुर',
  azamgarh: 'आजमगढ़',
  ghazipur: 'गाज़ीपुर',
  ballia: 'बलिया',
  mau: 'मऊ',
  deoria: 'देवरिया',
  kushinagar: 'कुशीनगर',
  basti: 'बस्ती',
  gonda: 'गोंडा',
  bahraich: 'बहराइच',
  sultanpur: 'सुल्तानपुर',
  amethi: 'अमेठी',
  pratapgarh: 'प्रतापगढ़',
  raebareli: 'रायबरेली',
  unnao: 'उन्नाव',
  barabanki: 'बाराबंकी',
  sitapur: 'सीतापुर',
  hardoi: 'हरदोई',
  moradabad: 'मुरादाबाद',
  saharanpur: 'सहारनपुर',
  ghaziabad: 'गाज़ियाबाद',
  noida: 'गौतम बुद्ध नगर (नोएडा)',
  'gautam buddha nagar': 'गौतम बुद्ध नगर (नोएडा)',
  aligarh: 'अलीगढ़',
  mathura: 'मथुरा',
  jhansi: 'झाँसी',
  mirzapur: 'मिर्ज़ापुर',
  sonbhadra: 'सोनभद्र',
  chandauli: 'चंदौली',
  bhadohi: 'भदोही',
  patna: 'पटना',
  gaya: 'गया',
  muzaffarpur: 'मुजफ्फरपुर',
  bhagalpur: 'भागलपुर',
  darbhanga: 'दरभंगा',
  purnia: 'पूर्णिया',
  saran: 'सारण (छपरा)',
  chapra: 'सारण (छपरा)',
  siwan: 'सीवान',
  gopalganj: 'गोपालगंज',
  bhojpur: 'भोजपुर (आरा)',
  buxar: 'बक्सर',
  rohtas: 'रोहतास',
  samastipur: 'समस्तीपुर',
  begusarai: 'बेगूसराय',
  vaishali: 'वैशाली',
  bhopal: 'भोपाल',
  indore: 'इंदौर',
  jabalpur: 'जबलपुर',
  gwalior: 'ग्वालियर',
  ujjain: 'उज्जैन',
  rewa: 'रीवा',
  satna: 'सतना',
  sagar: 'सागर',
  jaipur: 'जयपुर',
  jodhpur: 'जोधपुर',
  udaipur: 'उदयपुर',
  kota: 'कोटा',
  ajmer: 'अजमेर',
  bikaner: 'बीकानेर',
  sikar: 'सीकर',
  alwar: 'अलवर',
  mumbai: 'मुंबई',
  thane: 'ठाणे',
  pune: 'पुणे',
  nagpur: 'नागपुर',
  nashik: 'नासिक',
  kolhapur: 'कोल्हापुर',
  ranchi: 'रांची',
  dhanbad: 'धनबाद',
  jamshedpur: 'पूर्वी सिंहभूम (जमशेदपुर)',
  bokaro: 'बोकारो',
  hazaribagh: 'हजारीबाग',
  deoghar: 'देवघर',
  raipur: 'रायपुर',
  bilaspur: 'बिलासपुर',
  durg: 'दुर्ग',
  korba: 'कोरबा',
  dehradun: 'देहरादून',
  haridwar: 'हरिद्वार',
  nainital: 'नैनीताल',
  gurugram: 'गुरुग्राम',
  gurgaon: 'गुरुग्राम',
  faridabad: 'फरीदाबाद',
  rohtak: 'रोहतक',
  hisar: 'हिसार',
  karnal: 'करनाल',
  ambala: 'अंबाला',
  amritsar: 'अमृतसर',
  ludhiana: 'लुधियाना',
  jalandhar: 'जालंधर',
  patiala: 'पटियाला',
  ahmedabad: 'अहमदाबाद',
  surat: 'सूरत',
  vadodara: 'वडोदरा',
  rajkot: 'राजकोट',
  kolkata: 'कोलकाता',
  howrah: 'हावड़ा',
  'new delhi': 'नई दिल्ली',
  delhi: 'नई दिल्ली',
  hyderabad: 'हैदराबाद',
  chennai: 'चेन्नई',
  bengaluru: 'बेंगलुरु शहरी',
  bangalore: 'बेंगलुरु शहरी',
  guwahati: 'कामरूप महानगर (गुवाहाटी)',
  bhubaneswar: 'खोरधा (भुवनेश्वर)',
};

export function matchIndianStateKey(rawState: string, stateKeys: string[]): string | null {
  const norm = rawState.trim().toLowerCase();
  if (!norm) return null;

  // Handle common aliases from geocoders
  const aliasMap: Record<string, string> = {
    'national capital territory of delhi': 'delhi',
    'nct of delhi': 'delhi',
    orissa: 'odisha',
    uttaranchal: 'uttarakhand',
    pondicherry: 'puducherry',
    'jammu and kashmir': 'jammu & kashmir',
  };
  const effective = aliasMap[norm] || norm;

  for (const key of stateKeys) {
    const lowerKey = key.toLowerCase();
    const hindiPart = key.split('(')[0].trim().toLowerCase();
    const engMatch = key.match(/\(([^)]+)\)/);
    const engPart = engMatch ? engMatch[1].trim().toLowerCase() : '';
    if (
      lowerKey === effective ||
      hindiPart === effective ||
      engPart === effective ||
      (engPart && (effective.includes(engPart) || engPart.includes(effective))) ||
      (hindiPart && (effective.includes(hindiPart) || hindiPart.includes(effective)))
    ) {
      return key;
    }
  }
  return null;
}

export function cleanDistrictLabel(rawDistrict: string): string {
  return rawDistrict
    .replace(/\b(district|division|tehsil|taluka|sub-district)\b/gi, '')
    .replace(/(ज़िला|जिला|मंडल)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchDistrictInState(rawDistrict: string, stateDistricts: string[]): string | null {
  const cleaned = cleanDistrictLabel(rawDistrict);
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();

  // Direct match against Hindi/English district list
  for (const d of stateDistricts) {
    const dLower = d.toLowerCase();
    if (dLower === lower || dLower.includes(lower) || lower.includes(dLower.split('(')[0].trim())) {
      return d;
    }
  }

  // Bilingual alias match (English GPS name -> Hindi dropdown label)
  const mappedHi = ENGLISH_TO_HINDI_DISTRICTS[lower];
  if (mappedHi) {
    const found = stateDistricts.find(
      (d) => d === mappedHi || d.includes(mappedHi) || mappedHi.includes(d)
    );
    if (found) return found;
  }

  return null;
}

/**
 * 100% Free reverse geocoding using OpenStreetMap Nominatim with BigDataCloud fallback.
 * Zero paid API keys needed.
 */
export async function reverseGeocodeFree(
  lat: number,
  lng: number
): Promise<ReverseGeocodedAddress | null> {
  // Primary: OpenStreetMap Nominatim (free)
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7000);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        lat
      )}&lon=${encodeURIComponent(lng)}&addressdetails=1&accept-language=hi,en`,
      { signal: controller.signal }
    );
    window.clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      const addr = data?.address || {};
      const state = String(addr.state || addr.region || '').trim();
      const district = cleanDistrictLabel(
        String(addr.state_district || addr.county || addr.city_district || addr.city || '')
      );
      const village = String(
        addr.village ||
          addr.hamlet ||
          addr.town ||
          addr.suburb ||
          addr.city ||
          addr.municipality ||
          addr.neighbourhood ||
          ''
      ).trim();
      const pincode = String(addr.postcode || '')
        .replace(/\D/g, '')
        .slice(0, 6);
      const landmarkParts = [
        addr.house_number,
        addr.road,
        addr.neighbourhood,
        addr.suburb && addr.suburb !== village ? addr.suburb : '',
      ]
        .filter((v): v is string => Boolean(v && String(v).trim()))
        .map((v) => String(v).trim());
      const landmark = Array.from(new Set(landmarkParts)).join(', ').slice(0, 100);

      if (state || district || village || pincode) {
        return { state, district, village, pincode, landmark };
      }
    }
  } catch {
    // Fall through to free BigDataCloud reverse geocoder
  }

  // Fallback: BigDataCloud free client reverse geocoder
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 6000);
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
        lat
      )}&longitude=${encodeURIComponent(lng)}&localityLanguage=hi`,
      { signal: controller.signal }
    );
    window.clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      const state = String(data?.principalSubdivision || '').trim();
      const adminList: any[] = Array.isArray(data?.localityInfo?.administrative)
        ? data.localityInfo.administrative
        : [];
      const distEntry =
        adminList.find((a) => a?.adminLevel === 5 || a?.adminLevel === 6) ||
        adminList.find((a) => typeof a?.description === 'string' && /district/i.test(a.description));
      const district = cleanDistrictLabel(String(distEntry?.name || data?.city || ''));
      const village = String(data?.locality || data?.city || '').trim();
      const pincode = String(data?.postcode || '')
        .replace(/\D/g, '')
        .slice(0, 6);
      if (state || district || village || pincode) {
        return { state, district, village, pincode, landmark: '' };
      }
    }
  } catch {
    // Ignore fallback failure
  }

  return null;
}
