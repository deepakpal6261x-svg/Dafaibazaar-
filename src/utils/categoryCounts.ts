import {
  SERVICE_SUB_OPTIONS_MAP,
  VEHICLE_MAIN_GROUPS,
  type ServiceSubOptionMeta,
  type VehicleMainGroupId,
  type VehicleSubOptionMeta,
} from '../data/constants.ts';
import type { UserAccount } from '../types.ts';

export interface RegisteredCategoryCounts {
  categoryRegisteredShopCounts: Record<string, number>;
  serviceRegisteredCounts: Record<string, number>;
  serviceSubRegisteredCounts: Record<string, number>;
  vehicleGroupRegisteredCounts: Record<VehicleMainGroupId, number>;
  vehicleSubRegisteredCounts: Record<string, number>;
}

type CountableUser = Pick<
  UserAccount,
  'role' | 'status' | 'employeeCategory' | 'customCategoryName' | 'shopProfile' | 'serviceProfile'
>;

const DELIVERY_CARGO_KEYWORDS = [
  'पिकअप',
  'छोटा पिकअप',
  'ट्रक',
  'ट्रैक्टर',
  'ट्रॉली',
  'मालवाहक',
  'ढुलाई',
  'pickup',
  'truck',
  'tractor',
  'trolley',
  'cargo',
  'delivery',
  'डिलीवरी',
];

function buildSearchText(u: CountableUser): string {
  const sp = u.serviceProfile;
  return [
    sp?.vehicleType || '',
    sp?.serviceTitle || '',
    sp?.bio || '',
    ...(sp?.subTypes || []),
    u.customCategoryName || '',
  ]
    .join(' ')
    .toLowerCase();
}

export function userBelongsToVehicleGroup(u: CountableUser, groupId: VehicleMainGroupId): boolean {
  const cat = u.employeeCategory;
  if (!cat) return false;
  const text = buildSearchText(u);

  if (groupId === 'delivery_partner') {
    if (
      cat === 'delivery_partner' ||
      cat === 'divyang_tricycle_delivery' ||
      cat === 'thela_delivery'
    ) {
      return true;
    }
    if (
      cat === 'vehicle_driver' &&
      DELIVERY_CARGO_KEYWORDS.some((kw) => text.includes(kw.toLowerCase()))
    ) {
      return true;
    }
    return false;
  }

  // 'rider'
  if (cat === 'cycle_rider' || cat === 'cycle_rickshaw') return true;
  if (cat === 'vehicle_driver') {
    const isPureCargo =
      (text.includes('ट्रक') ||
        text.includes('truck') ||
        text.includes('पिकअप') ||
        text.includes('pickup') ||
        text.includes('ट्रैक्टर') ||
        text.includes('tractor')) &&
      !(
        text.includes('बाइक') ||
        text.includes('स्कूटी') ||
        text.includes('ऑटो') ||
        text.includes('कार') ||
        text.includes('जीप') ||
        text.includes('jeep') ||
        text.includes('सवारी जीप') ||
        text.includes('टैक्सी') ||
        text.includes('taxi') ||
        text.includes('बस') ||
        text.includes('bus') ||
        text.includes('बोलेरो') ||
        text.includes('टोटो') ||
        text.includes('toto') ||
        text.includes('बैटरी') ||
        text.includes('battery')
      );
    return !isPureCargo;
  }
  return false;
}

function userMatchesVehicleSub(u: CountableUser, sub: VehicleSubOptionMeta): boolean {
  if (!userBelongsToVehicleGroup(u, sub.groupId)) return false;
  const cat = u.employeeCategory;
  if (sub.id === 'rider_cycle') return cat === 'cycle_rider';
  if (sub.id === 'rider_cycle_rickshaw') {
    if (cat === 'cycle_rickshaw') return true;
    const tText = buildSearchText(u);
    return tText.includes('साइकिल रिक्शा') || tText.includes('cycle rickshaw');
  }
  if (sub.id === 'delivery_divyang_tricycle') return cat === 'divyang_tricycle_delivery';
  if (sub.id === 'delivery_thela') return cat === 'thela_delivery';

  const text = buildSearchText(u);
  if (sub.id === 'delivery_cycle') {
    return (
      cat === 'delivery_partner' &&
      (text.includes('साइकिल') || text.includes('cycle')) &&
      !(text.includes('ट्राइसाइकिल') || text.includes('tricycle') || text.includes('दिव्यांग'))
    );
  }
  if (sub.excludeKeywords && sub.excludeKeywords.some((kw) => text.includes(kw.toLowerCase()))) {
    return false;
  }
  return sub.matchKeywords.some((kw) => text.includes(kw.toLowerCase()));
}

function userMatchesServiceSub(u: CountableUser, sub: ServiceSubOptionMeta): boolean {
  if (u.employeeCategory !== sub.parentCategory) return false;
  const sp = u.serviceProfile;
  const text = [
    sp?.serviceTitle || '',
    sp?.bio || '',
    ...(sp?.subTypes || []),
    ...(sp?.classes || []),
    ...(sp?.subjects || []),
    u.customCategoryName || '',
  ]
    .join(' ')
    .toLowerCase();
  return sub.matchKeywords.some((kw) => text.includes(kw.toLowerCase()));
}

export function computeRegisteredCategoryCounts(users: CountableUser[]): RegisteredCategoryCounts {
  const categoryRegisteredShopCounts: Record<string, number> = {};
  const serviceRegisteredCounts: Record<string, number> = {};
  const serviceSubRegisteredCounts: Record<string, number> = {};
  const vehicleGroupRegisteredCounts: Record<VehicleMainGroupId, number> = {
    rider: 0,
    delivery_partner: 0,
  };
  const vehicleSubRegisteredCounts: Record<string, number> = {};

  for (const u of users) {
    if (u.role !== 'employee' || u.status === 'blocked') continue;

    // 1. Shop category counts
    let effectiveShopCatId: string | null = null;
    if (u.employeeCategory === 'shopkeeper' && u.shopProfile?.categoryId) {
      effectiveShopCatId = u.shopProfile.categoryId;
    } else if (u.employeeCategory === 'beauty_parlour') {
      effectiveShopCatId = 'all_beauty_parlour_shop';
    } else if (u.employeeCategory === 'csc_operator') {
      effectiveShopCatId = 'all_csc_center_shop';
    }
    if (effectiveShopCatId) {
      categoryRegisteredShopCounts[effectiveShopCatId] =
        (categoryRegisteredShopCounts[effectiveShopCatId] || 0) + 1;
    }

    // 2. Service category counts (including bridged Beauty Parlour & CSC shops)
    if (u.employeeCategory && u.employeeCategory !== 'shopkeeper') {
      serviceRegisteredCounts[u.employeeCategory] =
        (serviceRegisteredCounts[u.employeeCategory] || 0) + 1;
    } else if (
      u.employeeCategory === 'shopkeeper' &&
      u.shopProfile?.categoryId === 'all_beauty_parlour_shop'
    ) {
      serviceRegisteredCounts.beauty_parlour = (serviceRegisteredCounts.beauty_parlour || 0) + 1;
    } else if (
      u.employeeCategory === 'shopkeeper' &&
      u.shopProfile?.categoryId === 'all_csc_center_shop'
    ) {
      serviceRegisteredCounts.csc_operator = (serviceRegisteredCounts.csc_operator || 0) + 1;
    }

    // 3. Service sub-option counts (Mechanic, Tuition Teacher, etc.)
    if (u.employeeCategory && SERVICE_SUB_OPTIONS_MAP[u.employeeCategory]) {
      for (const sub of SERVICE_SUB_OPTIONS_MAP[u.employeeCategory]!) {
        if (userMatchesServiceSub(u, sub)) {
          serviceSubRegisteredCounts[sub.id] = (serviceSubRegisteredCounts[sub.id] || 0) + 1;
        }
      }
    }

    // 4. Vehicle main group counts (Rider & Delivery Partner)
    if (userBelongsToVehicleGroup(u, 'rider')) {
      vehicleGroupRegisteredCounts.rider += 1;
    }
    if (userBelongsToVehicleGroup(u, 'delivery_partner')) {
      vehicleGroupRegisteredCounts.delivery_partner += 1;
    }

    // 5. Vehicle sub-option counts (Cycle, Bike, Auto, Car, Pickup, Truck, etc.)
    for (const group of VEHICLE_MAIN_GROUPS) {
      for (const veh of group.vehicles) {
        if (userMatchesVehicleSub(u, veh)) {
          vehicleSubRegisteredCounts[veh.id] = (vehicleSubRegisteredCounts[veh.id] || 0) + 1;
        }
      }
    }
  }

  return {
    categoryRegisteredShopCounts,
    serviceRegisteredCounts,
    serviceSubRegisteredCounts,
    vehicleGroupRegisteredCounts,
    vehicleSubRegisteredCounts,
  };
}
