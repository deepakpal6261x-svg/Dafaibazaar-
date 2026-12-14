import type { Product, UserAccount } from '../types';

const BOOKING_SHOP_CATEGORY_IDS = new Set<string>([
  'all_beauty_parlour_shop',
  'all_csc_center_shop',
]);

const BOOKING_TEXT_KEYWORDS = [
  'बुकिंग',
  'बुक',
  'सेवा',
  'किराया',
  'किराए',
  'प्रति दिन',
  'प्रति घंटा',
  'प्रति विजिट',
  'प्रति ट्रिप',
  'प्रति महीना',
  'अपॉइंटमेंट',
  'booking',
  'service',
  'rental',
  'rent',
  'per day',
  'per hour',
  'per visit',
  'per trip',
  'appointment',
];

/**
 * Determines whether a shopkeeper/provider item or service should display
 * the single "बुक करें" (Book Now) button vs the single "खरीदें" (Buy) button.
 */
export function isBookingServiceShop(owner?: UserAccount | null): boolean {
  if (!owner) return false;
  if (owner.shopProfile?.categoryId && BOOKING_SHOP_CATEGORY_IDS.has(owner.shopProfile.categoryId)) {
    return true;
  }
  if (owner.employeeCategory && owner.employeeCategory !== 'shopkeeper') {
    return true;
  }
  return false;
}

export function isBookingServiceItem(product: Product, owner?: UserAccount | null): boolean {
  if (product.categoryId && BOOKING_SHOP_CATEGORY_IDS.has(product.categoryId)) {
    return true;
  }
  if (isBookingServiceShop(owner)) {
    return true;
  }
  const haystack = `${product.unitWeight || ''} ${product.name || ''}`.toLowerCase();
  return BOOKING_TEXT_KEYWORDS.some((kw) => haystack.includes(kw));
}
