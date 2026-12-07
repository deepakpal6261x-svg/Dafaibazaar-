import React from 'react';

interface CategoryArtworkProps {
  id: string;
  className?: string;
}

/**
 * Pure, high-contrast, 100% TEXT-FREE pictorial illustrations designed so low-literacy
 * and non-reading users immediately recognize every shop category, vehicle, tricycle,
 * delivery service, and local service without a single letter or word inside the image.
 */
export const CategoryArtwork: React.FC<CategoryArtworkProps> = ({ id, className = 'w-full h-full' }) => {
  const renderScene = () => {
    switch (id) {
      /* =====================================================================
         1. VEHICLES, TRICYCLE & DELIVERY (HIGH CLARITY PICTORIAL SCENES)
         ===================================================================== */
      case 'divyang_tricycle_delivery':
        return (
          <g>
            {/* Warm sunlit background + road */}
            <rect width="400" height="300" fill="#ECFDF5" />
            <circle cx="332" cy="58" r="28" fill="#FDE68A" />
            <path d="M0 218 Q120 198 260 210 T400 205 L400 300 L0 300 Z" fill="#D1FAE5" />
            <rect x="0" y="236" width="400" height="64" fill="#CBD5E1" />
            <line x1="20" y1="268" x2="72" y2="268" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
            <line x1="120" y1="268" x2="178" y2="268" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
            <line x1="226" y1="268" x2="284" y2="268" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
            <line x1="330" y1="268" x2="380" y2="268" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />

            {/* Adaptive 3-Wheel Hand-Crank Tricycle */}
            {/* Rear Left Wheel (Large spoked wheel) */}
            <g transform="translate(115, 214)">
              <circle r="48" fill="#FFFFFF" stroke="#0F172A" strokeWidth="9" />
              <circle r="36" fill="none" stroke="#94A3B8" strokeWidth="2.5" />
              <line x1="-44" y1="0" x2="44" y2="0" stroke="#64748B" strokeWidth="2.5" />
              <line x1="0" y1="-44" x2="0" y2="44" stroke="#64748B" strokeWidth="2.5" />
              <line x1="-31" y1="-31" x2="31" y2="31" stroke="#64748B" strokeWidth="2.5" />
              <line x1="31" y1="-31" x2="-31" y2="31" stroke="#64748B" strokeWidth="2.5" />
              <circle r="10" fill="#047857" />
            </g>
            {/* Second Rear Wheel offset behind for clear 3-wheel silhouette */}
            <circle cx="152" cy="216" r="34" fill="none" stroke="#334155" strokeWidth="6" strokeDasharray="8 4" opacity="0.65" />

            {/* Front Wheel */}
            <g transform="translate(296, 224)">
              <circle r="36" fill="#FFFFFF" stroke="#0F172A" strokeWidth="8" />
              <line x1="-32" y1="0" x2="32" y2="0" stroke="#64748B" strokeWidth="2" />
              <line x1="0" y1="-32" x2="0" y2="32" stroke="#64748B" strokeWidth="2" />
              <line x1="-22" y1="-22" x2="22" y2="22" stroke="#64748B" strokeWidth="2" />
              <line x1="22" y1="-22" x2="-22" y2="22" stroke="#64748B" strokeWidth="2" />
              <circle r="8" fill="#047857" />
            </g>

            {/* Tricycle Chassis Frame & Seat */}
            <path d="M115 214 L216 214 L268 158 L296 224" fill="none" stroke="#047857" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M108 168 L174 168 L174 214" fill="none" stroke="#065F46" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
            {/* Comfortable Backrest & Cushioned Seat */}
            <rect x="96" y="108" width="16" height="66" rx="8" fill="#0F766E" />
            <rect x="102" y="160" width="76" height="16" rx="7" fill="#0F766E" />
            {/* Footrest */}
            <path d="M180 202 L222 202" stroke="#334155" strokeWidth="7" strokeLinecap="round" />

            {/* Hand-Crank Pedals & Chain */}
            <line x1="268" y1="158" x2="246" y2="118" stroke="#0F172A" strokeWidth="7" strokeLinecap="round" />
            <circle cx="246" cy="118" r="14" fill="#F59E0B" stroke="#92400E" strokeWidth="3" />
            <path d="M246 118 L226 106" stroke="#1E293B" strokeWidth="5" strokeLinecap="round" />
            <line x1="246" y1="132" x2="286" y2="216" stroke="#475569" strokeWidth="3" strokeDasharray="5 3" />

            {/* Friendly Rider seated on Tricycle */}
            <circle cx="152" cy="88" r="22" fill="#FDBA74" />
            <path d="M130 85 Q152 60 174 85" fill="#1E293B" />
            <path d="M128 112 Q152 104 176 114 L182 162 L122 162 Z" fill="#EA580C" />
            {/* Arm holding hand-crank */}
            <path d="M168 124 L206 122 L228 108" fill="none" stroke="#FDBA74" strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" />
            {/* Seated legs resting on footrest */}
            <path d="M160 162 L202 168 L206 198" fill="none" stroke="#1E3A8A" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" />

            {/* Large Front Delivery Box & Grocery Basket */}
            <rect x="268" y="110" width="84" height="62" rx="10" fill="#D97706" stroke="#92400E" strokeWidth="4" />
            <rect x="278" y="122" width="64" height="14" rx="4" fill="#FDE68A" />
            {/* Groceries peeking out: green leaf, red tomato, milk bottle */}
            <circle cx="294" cy="104" r="13" fill="#EF4444" />
            <ellipse cx="316" cy="100" rx="14" ry="11" fill="#16A34A" />
            <rect x="330" y="84" width="14" height="28" rx="4" fill="#FFFFFF" stroke="#0284C7" strokeWidth="3" />
            {/* Rear parcel box behind seat */}
            <rect x="50" y="124" width="44" height="44" rx="7" fill="#B45309" stroke="#78350F" strokeWidth="3" />
            <line x1="72" y1="124" x2="72" y2="168" stroke="#FDE68A" strokeWidth="5" />
          </g>
        );

      case 'cycle_rider':
        return (
          <g>
            <rect width="400" height="300" fill="#F0FDF4" />
            <circle cx="336" cy="54" r="26" fill="#FDE047" />
            <rect x="0" y="236" width="400" height="64" fill="#CBD5E1" />
            <line x1="30" y1="268" x2="95" y2="268" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
            <line x1="160" y1="268" x2="230" y2="268" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
            <line x1="295" y1="268" x2="365" y2="268" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />

            {/* Rear Wheel */}
            <g transform="translate(114, 214)">
              <circle r="46" fill="#FFFFFF" stroke="#0F172A" strokeWidth="8" />
              <line x1="-42" y1="0" x2="42" y2="0" stroke="#94A3B8" strokeWidth="2" />
              <line x1="0" y1="-42" x2="0" y2="42" stroke="#94A3B8" strokeWidth="2" />
              <line x1="-30" y1="-30" x2="30" y2="30" stroke="#94A3B8" strokeWidth="2" />
              <line x1="30" y1="-30" x2="-30" y2="30" stroke="#94A3B8" strokeWidth="2" />
              <circle r="8" fill="#15803D" />
            </g>
            {/* Front Wheel */}
            <g transform="translate(292, 214)">
              <circle r="46" fill="#FFFFFF" stroke="#0F172A" strokeWidth="8" />
              <line x1="-42" y1="0" x2="42" y2="0" stroke="#94A3B8" strokeWidth="2" />
              <line x1="0" y1="-42" x2="0" y2="42" stroke="#94A3B8" strokeWidth="2" />
              <line x1="-30" y1="-30" x2="30" y2="30" stroke="#94A3B8" strokeWidth="2" />
              <line x1="30" y1="-30" x2="-30" y2="30" stroke="#94A3B8" strokeWidth="2" />
              <circle r="8" fill="#15803D" />
            </g>
            {/* Bicycle Frame */}
            <path d="M114 214 L196 214 L264 134 L164 134 Z" fill="none" stroke="#15803D" strokeWidth="9" strokeLinejoin="round" />
            <line x1="196" y1="214" x2="164" y2="120" stroke="#15803D" strokeWidth="9" strokeLinecap="round" />
            <line x1="292" y1="214" x2="258" y2="106" stroke="#15803D" strokeWidth="9" strokeLinecap="round" />
            <path d="M144 116 L186 116" stroke="#1E293B" strokeWidth="10" strokeLinecap="round" />
            <path d="M242 104 L276 104" stroke="#1E293B" strokeWidth="8" strokeLinecap="round" />

            {/* Rear Carrier with Parcel Box */}
            <line x1="72" y1="158" x2="152" y2="158" stroke="#334155" strokeWidth="6" strokeLinecap="round" />
            <rect x="66" y="102" width="70" height="54" rx="8" fill="#D97706" stroke="#92400E" strokeWidth="4" />
            <line x1="101" y1="102" x2="101" y2="156" stroke="#FDE68A" strokeWidth="7" />

            {/* Front Basket with Fresh Vegetables & Milk Can */}
            <path d="M276 114 L344 114 L334 166 L284 166 Z" fill="#B45309" stroke="#78350F" strokeWidth="4" />
            <circle cx="298" cy="106" r="14" fill="#EF4444" />
            <circle cx="322" cy="104" r="14" fill="#22C55E" />
            <rect x="306" y="80" width="16" height="28" rx="4" fill="#E2E8F0" stroke="#475569" strokeWidth="2.5" />
          </g>
        );

      case 'delivery_partner':
        return (
          <g>
            <rect width="400" height="300" fill="#FFF7ED" />
            <rect x="0" y="236" width="400" height="64" fill="#CBD5E1" />
            <line x1="36" y1="268" x2="108" y2="268" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
            <line x1="176" y1="268" x2="248" y2="268" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
            <line x1="308" y1="268" x2="372" y2="268" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />

            {/* Scooter Wheels */}
            <circle cx="132" cy="224" r="34" fill="#1E293B" />
            <circle cx="132" cy="224" r="16" fill="#E2E8F0" />
            <circle cx="292" cy="224" r="34" fill="#1E293B" />
            <circle cx="292" cy="224" r="16" fill="#E2E8F0" />

            {/* Scooter Body */}
            <path d="M98 214 Q112 162 184 164 L224 206 L256 206 L264 128 L294 128 L314 204 L106 218 Z" fill="#EA580C" />
            <rect x="148" y="148" width="66" height="20" rx="10" fill="#0F172A" />
            <circle cx="304" cy="138" r="12" fill="#FEF08A" stroke="#CA8A04" strokeWidth="3" />
            <path d="M262 114 L290 114" stroke="#0F172A" strokeWidth="8" strokeLinecap="round" />

            {/* Large Green Delivery Box on Rear */}
            <rect x="64" y="84" width="84" height="72" rx="12" fill="#059669" stroke="#065F46" strokeWidth="4" />
            <rect x="74" y="96" width="64" height="12" rx="5" fill="#A7F3D0" />

            {/* Rider Helmet + Torso */}
            <circle cx="212" cy="82" r="24" fill="#047857" />
            <path d="M214 74 L236 74 L234 90 L214 90 Z" fill="#BAE6FD" />
            <path d="M188 110 Q212 102 234 114 L226 154 L182 154 Z" fill="#F97316" />
            <path d="M224 120 L264 116" stroke="#FDBA74" strokeWidth="12" strokeLinecap="round" />

            {/* Cardboard Parcel Box in Corner */}
            <rect x="330" y="170" width="52" height="52" rx="6" fill="#D97706" stroke="#92400E" strokeWidth="3" />
            <line x1="356" y1="170" x2="356" y2="222" stroke="#FEF3C7" strokeWidth="6" />
          </g>
        );

      case 'vehicle_driver':
        return (
          <g>
            <rect width="400" height="300" fill="#FEFCE8" />
            <rect x="0" y="234" width="400" height="66" fill="#CBD5E1" />
            <line x1="30" y1="268" x2="105" y2="268" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
            <line x1="170" y1="268" x2="245" y2="268" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
            <line x1="305" y1="268" x2="375" y2="268" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />

            {/* Classic Indian Green & Yellow Auto-Rickshaw */}
            <path d="M62 212 L62 126 Q62 84 116 84 L208 84 Q236 84 246 122 L258 176 L258 212 Z" fill="#15803D" />
            {/* Yellow Roof Canopy */}
            <path d="M62 128 Q62 82 116 82 L208 82 Q232 82 242 116 L62 116 Z" fill="#FACC15" />
            {/* Yellow Stripe */}
            <rect x="62" y="168" width="196" height="22" fill="#FACC15" />
            {/* Windows */}
            <rect x="78" y="122" width="56" height="40" rx="6" fill="#E0F2FE" />
            <rect x="146" y="122" width="56" height="40" rx="6" fill="#E0F2FE" />
            <path d="M212 122 L236 122 L244 162 L212 162 Z" fill="#BAE6FD" />
            {/* Headlight */}
            <circle cx="258" cy="186" r="10" fill="#FEF08A" stroke="#CA8A04" strokeWidth="3" />
            {/* Wheels */}
            <circle cx="106" cy="218" r="28" fill="#0F172A" />
            <circle cx="106" cy="218" r="12" fill="#E2E8F0" />
            <circle cx="226" cy="218" r="28" fill="#0F172A" />
            <circle cx="226" cy="218" r="12" fill="#E2E8F0" />

            {/* Compact Pickup / Car silhouette behind on right */}
            <rect x="278" y="152" width="102" height="58" rx="10" fill="#2563EB" />
            <path d="M294 152 L310 116 L362 116 L376 152 Z" fill="#3B82F6" />
            <rect x="314" y="124" width="42" height="24" rx="4" fill="#DBEAFE" />
            <circle cx="304" cy="216" r="22" fill="#0F172A" />
            <circle cx="304" cy="216" r="9" fill="#E2E8F0" />
            <circle cx="356" cy="216" r="22" fill="#0F172A" />
            <circle cx="356" cy="216" r="9" fill="#E2E8F0" />
          </g>
        );

      /* =====================================================================
         2. LOCAL SERVICES (CSC, LABOUR, MECHANIC, BEAUTY, TUITION, OTHER)
         ===================================================================== */
      case 'csc_operator':
      case 'all_csc_center_shop':
        return (
          <g>
            <rect width="400" height="300" fill="#EFF6FF" />
            {/* Desk */}
            <rect x="34" y="220" width="332" height="24" rx="8" fill="#92400E" />
            {/* Desktop Monitor */}
            <rect x="92" y="58" width="154" height="114" rx="12" fill="#1E293B" />
            <rect x="104" y="70" width="130" height="88" rx="6" fill="#38BDF8" />
            {/* Simple Document & Check Silhouette on Screen */}
            <rect x="132" y="84" width="74" height="60" rx="6" fill="#FFFFFF" />
            <circle cx="152" cy="106" r="10" fill="#2563EB" />
            <line x1="168" y1="102" x2="196" y2="102" stroke="#94A3B8" strokeWidth="5" strokeLinecap="round" />
            <line x1="168" y1="114" x2="192" y2="114" stroke="#94A3B8" strokeWidth="5" strokeLinecap="round" />
            <line x1="144" y1="130" x2="194" y2="130" stroke="#10B981" strokeWidth="5" strokeLinecap="round" />
            {/* Monitor Stand */}
            <rect x="154" y="172" width="30" height="32" fill="#475569" />
            <rect x="128" y="202" width="82" height="16" rx="6" fill="#334155" />
            {/* Printer on Right */}
            <rect x="268" y="136" width="84" height="58" rx="10" fill="#475569" />
            <rect x="284" y="106" width="52" height="34" rx="4" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="3" />
            <rect x="282" y="182" width="56" height="34" rx="4" fill="#F8FAFC" stroke="#94A3B8" strokeWidth="3" />
            <circle cx="336" cy="154" r="5" fill="#22C55E" />
          </g>
        );

      case 'labour':
        return (
          <g>
            <rect width="400" height="300" fill="#FEF3C7" />
            {/* Neat Brick Stack */}
            <rect x="52" y="196" width="76" height="34" rx="5" fill="#C2410C" stroke="#7C2D12" strokeWidth="3" />
            <rect x="132" y="196" width="76" height="34" rx="5" fill="#EA580C" stroke="#7C2D12" strokeWidth="3" />
            <rect x="92" y="158" width="76" height="34" rx="5" fill="#DC2626" stroke="#7C2D12" strokeWidth="3" />
            <rect x="172" y="158" width="76" height="34" rx="5" fill="#C2410C" stroke="#7C2D12" strokeWidth="3" />
            {/* Yellow Safety Helmet */}
            <path d="M126 116 Q178 46 230 116 Z" fill="#FACC15" stroke="#A16207" strokeWidth="5" />
            <rect x="114" y="114" width="128" height="18" rx="9" fill="#EAB308" stroke="#A16207" strokeWidth="4" />
            <rect x="168" y="64" width="20" height="50" rx="6" fill="#FEF08A" />
            {/* Masonry Trowel */}
            <path d="M270 120 L344 162 L276 218 Z" fill="#94A3B8" stroke="#334155" strokeWidth="4" strokeLinejoin="round" />
            <path d="M276 168 L244 200" stroke="#334155" strokeWidth="8" strokeLinecap="round" />
            <rect x="218" y="198" width="38" height="18" rx="9" transform="rotate(-45 237 207)" fill="#92400E" />
          </g>
        );

      case 'mechanic':
        return (
          <g>
            <rect width="400" height="300" fill="#F1F5F9" />
            {/* Cog Gear */}
            <g transform="translate(274, 152)">
              <circle r="58" fill="#64748B" />
              <circle r="44" fill="#94A3B8" />
              <circle r="20" fill="#F1F5F9" />
              <rect x="-12" y="-72" width="24" height="22" rx="4" fill="#64748B" />
              <rect x="-12" y="50" width="24" height="22" rx="4" fill="#64748B" />
              <rect x="-72" y="-12" width="22" height="24" rx="4" fill="#64748B" />
              <rect x="50" y="-12" width="22" height="24" rx="4" fill="#64748B" />
            </g>
            {/* Large Spanner Wrench */}
            <g transform="rotate(-32 162 156)">
              <rect x="86" y="142" width="154" height="28" rx="12" fill="#1D4ED8" />
              <circle cx="84" cy="156" r="34" fill="#1D4ED8" />
              <rect x="46" y="143" width="34" height="26" rx="4" fill="#F1F5F9" />
              <circle cx="242" cy="156" r="24" fill="#1D4ED8" />
              <circle cx="242" cy="156" r="10" fill="#F1F5F9" />
            </g>
            {/* Red Screwdriver */}
            <g transform="rotate(35 162 172)">
              <rect x="76" y="160" width="68" height="28" rx="12" fill="#DC2626" />
              <rect x="144" y="169" width="112" height="10" fill="#475569" />
              <polygon points="256,167 272,174 256,181" fill="#334155" />
            </g>
            {/* Glowing Bulb for Electrician */}
            <circle cx="106" cy="74" r="26" fill="#FDE047" stroke="#CA8A04" strokeWidth="4" />
            <rect x="96" y="98" width="20" height="16" rx="4" fill="#475569" />
          </g>
        );

      case 'beauty_parlour':
      case 'all_beauty_parlour_shop':
        return (
          <g>
            <rect width="400" height="300" fill="#FDF2F8" />
            {/* Vanity Mirror */}
            <ellipse cx="152" cy="130" rx="68" ry="82" fill="#F472B6" stroke="#BE185D" strokeWidth="6" />
            <ellipse cx="152" cy="130" rx="52" ry="66" fill="#E0F2FE" />
            <line x1="122" y1="92" x2="150" y2="120" stroke="#FFFFFF" strokeWidth="7" strokeLinecap="round" opacity="0.8" />
            <rect x="136" y="210" width="32" height="28" fill="#BE185D" />
            <ellipse cx="152" cy="242" rx="46" ry="12" fill="#DB2777" />
            {/* Lipstick */}
            <rect x="260" y="156" width="38" height="78" rx="6" fill="#1E293B" />
            <rect x="266" y="128" width="26" height="30" fill="#F59E0B" />
            <path d="M268 128 L268 94 Q282 78 290 98 L290 128 Z" fill="#E11D48" />
            {/* Colourful Bangles */}
            <circle cx="332" cy="204" r="32" fill="none" stroke="#F59E0B" strokeWidth="8" />
            <circle cx="322" cy="214" r="30" fill="none" stroke="#EC4899" strokeWidth="8" />
            {/* Comb */}
            <rect x="258" y="54" width="102" height="18" rx="6" fill="#9333EA" />
            <g stroke="#9333EA" strokeWidth="5" strokeLinecap="round">
              <line x1="268" y1="72" x2="268" y2="96" />
              <line x1="282" y1="72" x2="282" y2="96" />
              <line x1="296" y1="72" x2="296" y2="96" />
              <line x1="310" y1="72" x2="310" y2="96" />
              <line x1="324" y1="72" x2="324" y2="96" />
              <line x1="338" y1="72" x2="338" y2="96" />
              <line x1="352" y1="72" x2="352" y2="96" />
            </g>
          </g>
        );

      case 'boys_salon':
        return (
          <g>
            <rect width="400" height="300" fill="#EFF6FF" />
            {/* Wall Mirror */}
            <rect x="64" y="42" width="150" height="190" rx="14" fill="#1E3A8A" />
            <rect x="76" y="54" width="126" height="166" rx="8" fill="#BAE6FD" />
            <line x1="94" y1="78" x2="128" y2="112" stroke="#FFFFFF" strokeWidth="7" strokeLinecap="round" opacity="0.8" />
            {/* Grooming Scissors */}
            <g transform="translate(290, 124) rotate(-25)">
              <circle cx="-18" cy="48" r="16" fill="none" stroke="#1E293B" strokeWidth="7" />
              <circle cx="18" cy="48" r="16" fill="none" stroke="#1E293B" strokeWidth="7" />
              <line x1="-10" y1="34" x2="14" y2="-48" stroke="#64748B" strokeWidth="9" strokeLinecap="round" />
              <line x1="10" y1="34" x2="-14" y2="-48" stroke="#475569" strokeWidth="9" strokeLinecap="round" />
              <circle cx="0" cy="-2" r="5" fill="#F59E0B" />
            </g>
            {/* Barber Comb */}
            <rect x="242" y="218" width="116" height="18" rx="6" fill="#0F172A" />
            <g stroke="#0F172A" strokeWidth="4" strokeLinecap="round">
              <line x1="252" y1="236" x2="252" y2="256" />
              <line x1="266" y1="236" x2="266" y2="256" />
              <line x1="280" y1="236" x2="280" y2="256" />
              <line x1="294" y1="236" x2="294" y2="256" />
              <line x1="308" y1="236" x2="308" y2="256" />
              <line x1="322" y1="236" x2="322" y2="256" />
              <line x1="336" y1="236" x2="336" y2="256" />
              <line x1="350" y1="236" x2="350" y2="256" />
            </g>
          </g>
        );

      case 'tuition_teacher':
        return (
          <g>
            <rect width="400" height="300" fill="#EEF2FF" />
            {/* Green Classroom Chalkboard */}
            <rect x="64" y="42" width="272" height="148" rx="12" fill="#92400E" />
            <rect x="78" y="56" width="244" height="120" rx="6" fill="#065F46" />
            {/* Pure geometric shapes drawn on board (ZERO text/letters!) */}
            <polygon points="116,144 148,84 180,144" fill="none" stroke="#FEF08A" strokeWidth="5" strokeLinejoin="round" />
            <circle cx="248" cy="116" r="28" fill="none" stroke="#93C5FD" strokeWidth="5" />
            <line x1="220" y1="116" x2="276" y2="116" stroke="#93C5FD" strokeWidth="3" strokeDasharray="5 4" />
            {/* Open Book */}
            <path d="M96 206 Q146 190 198 208 L198 266 Q146 248 96 264 Z" fill="#FFFFFF" stroke="#4338CA" strokeWidth="4" />
            <path d="M300 206 Q250 190 198 208 L198 266 Q250 248 300 264 Z" fill="#F8FAFC" stroke="#4338CA" strokeWidth="4" />
            {/* Yellow Pencil */}
            <g transform="rotate(-14 316 218)">
              <rect x="274" y="210" width="84" height="18" rx="4" fill="#FACC15" stroke="#A16207" strokeWidth="3" />
              <polygon points="274,210 250,219 274,228" fill="#FDE68A" stroke="#A16207" strokeWidth="3" />
              <polygon points="256,217 250,219 256,221" fill="#1E293B" />
            </g>
          </g>
        );

      case 'other_provider':
        return (
          <g>
            <rect width="400" height="300" fill="#F0FDFA" />
            {/* Colourful Event Tent Canopy */}
            <polygon points="48,136 200,52 352,136" fill="#0D9488" />
            <polygon points="104,136 200,52 296,136" fill="#F59E0B" />
            <rect x="64" y="136" width="12" height="122" fill="#475569" />
            <rect x="324" y="136" width="12" height="122" fill="#475569" />
            {/* Camera */}
            <rect x="116" y="176" width="86" height="62" rx="10" fill="#1E293B" />
            <rect x="136" y="162" width="34" height="18" rx="4" fill="#334155" />
            <circle cx="159" cy="207" r="20" fill="#38BDF8" stroke="#E2E8F0" strokeWidth="5" />
            {/* Catering Vessel / Handi */}
            <ellipse cx="264" cy="220" rx="44" ry="30" fill="#D97706" stroke="#92400E" strokeWidth="4" />
            <ellipse cx="264" cy="196" rx="36" ry="10" fill="#FDE68A" stroke="#92400E" strokeWidth="3" />
          </g>
        );

      /* =====================================================================
         3. SHOP CATEGORIES (100% TEXT-FREE OBJECT ARTWORK)
         ===================================================================== */
      case 'milk_dairy':
        return (
          <g>
            <rect width="400" height="300" fill="#EFF6FF" />
            <ellipse cx="200" cy="248" rx="148" ry="20" fill="#DBEAFE" />
            {/* Steel Milk Can */}
            <path d="M98 118 L184 118 L194 238 L88 238 Z" fill="#E2E8F0" stroke="#475569" strokeWidth="5" />
            <rect x="112" y="84" width="58" height="34" rx="6" fill="#CBD5E1" stroke="#475569" strokeWidth="5" />
            <rect x="104" y="72" width="74" height="16" rx="8" fill="#94A3B8" stroke="#475569" strokeWidth="4" />
            {/* Milk Glass */}
            <path d="M224 140 L278 140 L270 238 L232 238 Z" fill="#FFFFFF" stroke="#0284C7" strokeWidth="5" />
            <ellipse cx="251" cy="148" rx="24" ry="7" fill="#E0F2FE" />
            {/* Clay Dahi Matka + White Paneer Cubes */}
            <ellipse cx="320" cy="212" rx="40" ry="30" fill="#C2410C" stroke="#7C2D12" strokeWidth="4" />
            <ellipse cx="320" cy="190" rx="30" ry="10" fill="#FFFFFF" />
            <rect x="288" y="130" width="30" height="24" rx="4" fill="#FEFCE8" stroke="#CA8A04" strokeWidth="3" />
            <rect x="314" y="140" width="30" height="24" rx="4" fill="#FFFFFF" stroke="#CA8A04" strokeWidth="3" />
          </g>
        );

      case 'clothing':
        return (
          <g>
            <rect width="400" height="300" fill="#FFF1F2" />
            {/* Hanger + Kurta / Shirt */}
            <path d="M126 78 Q144 54 162 78 L216 108 L72 108 Z" fill="none" stroke="#92400E" strokeWidth="6" strokeLinejoin="round" />
            <path d="M84 106 L204 106 L228 156 L194 170 L186 144 L186 246 L102 246 L102 144 L94 170 L60 156 Z" fill="#E11D48" stroke="#9F1239" strokeWidth="4" />
            <line x1="144" y1="106" x2="144" y2="174" stroke="#FDE047" strokeWidth="6" />
            {/* Folded Silk Saree Stack */}
            <rect x="234" y="168" width="120" height="36" rx="8" fill="#F59E0B" stroke="#B45309" strokeWidth="4" />
            <rect x="234" y="206" width="120" height="36" rx="8" fill="#0D9488" stroke="#115E59" strokeWidth="4" />
            <rect x="248" y="132" width="96" height="34" rx="8" fill="#7C3AED" stroke="#5B21B6" strokeWidth="4" />
            <line x1="238" y1="186" x2="350" y2="186" stroke="#FEF08A" strokeWidth="5" />
            <line x1="238" y1="224" x2="350" y2="224" stroke="#FEF08A" strokeWidth="5" />
          </g>
        );

      case 'footwear':
        return (
          <g>
            <rect width="400" height="300" fill="#F8FAFC" />
            <ellipse cx="200" cy="242" rx="150" ry="18" fill="#E2E8F0" />
            {/* Sport Shoe */}
            <path d="M58 184 Q70 118 124 126 L176 168 L224 176 Q244 182 242 212 L58 212 Z" fill="#2563EB" stroke="#1E3A8A" strokeWidth="5" />
            <rect x="54" y="208" width="192" height="20" rx="9" fill="#FFFFFF" stroke="#1E3A8A" strokeWidth="4" />
            <line x1="126" y1="142" x2="148" y2="156" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" />
            <line x1="144" y1="154" x2="166" y2="168" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" />
            {/* Leather Chappal / Sandal */}
            <ellipse cx="308" cy="166" rx="42" ry="72" fill="#B45309" stroke="#78350F" strokeWidth="5" />
            <path d="M276 146 Q308 112 340 146" fill="none" stroke="#FDE68A" strokeWidth="10" strokeLinecap="round" />
            <line x1="308" y1="118" x2="308" y2="144" stroke="#FDE68A" strokeWidth="8" strokeLinecap="round" />
          </g>
        );

      case 'mobile_electronics':
        return (
          <g>
            <rect width="400" height="300" fill="#EEF2FF" />
            {/* Blank-Screen Smartphone (zero text) */}
            <rect x="74" y="48" width="114" height="204" rx="18" fill="#0F172A" />
            <rect x="86" y="68" width="90" height="156" rx="8" fill="#38BDF8" />
            <circle cx="131" cy="238" r="7" fill="#64748B" />
            {/* App colour tiles on screen (no letters) */}
            <rect x="98" y="84" width="28" height="28" rx="6" fill="#22C55E" />
            <rect x="136" y="84" width="28" height="28" rx="6" fill="#F97316" />
            <rect x="98" y="124" width="28" height="28" rx="6" fill="#EAB308" />
            <rect x="136" y="124" width="28" height="28" rx="6" fill="#EC4899" />
            {/* Glowing LED Bulb */}
            <circle cx="282" cy="96" r="38" fill="#FEF08A" stroke="#EAB308" strokeWidth="5" />
            <rect x="266" y="132" width="32" height="24" rx="6" fill="#64748B" />
            {/* Table Fan */}
            <circle cx="292" cy="212" r="42" fill="#FFFFFF" stroke="#334155" strokeWidth="5" />
            <ellipse cx="292" cy="190" rx="10" ry="20" fill="#2563EB" />
            <ellipse cx="274" cy="222" rx="20" ry="10" transform="rotate(-30 274 222)" fill="#2563EB" />
            <ellipse cx="310" cy="222" rx="20" ry="10" transform="rotate(30 310 222)" fill="#2563EB" />
            <circle cx="292" cy="212" r="9" fill="#1E293B" />
          </g>
        );

      case 'medical_store':
        return (
          <g>
            <rect width="400" height="300" fill="#ECFDF5" />
            {/* First Aid Box with Red Cross */}
            <rect x="64" y="96" width="166" height="136" rx="16" fill="#FFFFFF" stroke="#047857" strokeWidth="6" />
            <path d="M114 96 L114 72 Q147 62 180 72 L180 96" fill="none" stroke="#047857" strokeWidth="8" />
            <rect x="135" y="124" width="24" height="80" rx="4" fill="#DC2626" />
            <rect x="107" y="152" width="80" height="24" rx="4" fill="#DC2626" />
            {/* Syrup Bottle */}
            <rect x="256" y="106" width="64" height="126" rx="12" fill="#D97706" stroke="#78350F" strokeWidth="4" />
            <rect x="270" y="82" width="36" height="24" rx="5" fill="#1E293B" />
            <rect x="264" y="144" width="48" height="46" rx="4" fill="#FFFFFF" />
            {/* Two Capsules */}
            <g transform="rotate(-30 330 82)">
              <rect x="298" y="68" width="56" height="24" rx="12" fill="#EF4444" />
              <rect x="326" y="68" width="28" height="24" rx="12" fill="#FDE047" />
            </g>
          </g>
        );

      case 'furniture_hardware':
        return (
          <g>
            <rect width="400" height="300" fill="#FFFBEB" />
            {/* Wooden Chair */}
            <rect x="74" y="64" width="92" height="96" rx="8" fill="#B45309" stroke="#78350F" strokeWidth="4" />
            <rect x="88" y="82" width="64" height="20" rx="4" fill="#FEF3C7" />
            <rect x="68" y="156" width="108" height="22" rx="6" fill="#D97706" stroke="#78350F" strokeWidth="4" />
            <rect x="76" y="178" width="14" height="72" fill="#78350F" />
            <rect x="154" y="178" width="14" height="72" fill="#78350F" />
            {/* Hammer */}
            <rect x="252" y="128" width="18" height="120" rx="6" fill="#92400E" />
            <rect x="220" y="96" width="84" height="34" rx="8" fill="#475569" stroke="#1E293B" strokeWidth="4" />
            {/* Brass Padlock */}
            <path d="M312 182 L312 156 Q336 132 360 156 L360 182" fill="none" stroke="#64748B" strokeWidth="10" />
            <rect x="300" y="182" width="72" height="62" rx="10" fill="#F59E0B" stroke="#B45309" strokeWidth="4" />
            <circle cx="336" cy="212" r="9" fill="#78350F" />
          </g>
        );

      case 'fish_meat':
        return (
          <g>
            <rect width="400" height="300" fill="#FFF1F2" />
            {/* Fresh Fish */}
            <path d="M62 126 Q142 64 230 126 Q142 188 62 126 Z" fill="#0284C7" stroke="#0C4A6E" strokeWidth="5" />
            <polygon points="224,126 266,88 266,164" fill="#0369A1" stroke="#0C4A6E" strokeWidth="4" />
            <circle cx="104" cy="118" r="8" fill="#FFFFFF" />
            <circle cx="104" cy="118" r="4" fill="#0F172A" />
            {/* Chicken Drumstick */}
            <g transform="rotate(-18 296 196)">
              <ellipse cx="294" cy="196" rx="44" ry="28" fill="#EA580C" stroke="#9A3412" strokeWidth="4" />
              <rect x="330" y="188" width="38" height="16" rx="6" fill="#FEF3C7" stroke="#9A3412" strokeWidth="3" />
              <circle cx="368" cy="190" r="8" fill="#FEF3C7" />
              <circle cx="368" cy="202" r="8" fill="#FEF3C7" />
            </g>
            {/* Basket of Eggs */}
            <path d="M74 218 L186 218 L174 256 L86 256 Z" fill="#B45309" stroke="#78350F" strokeWidth="4" />
            <ellipse cx="106" cy="208" rx="18" ry="22" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="3" />
            <ellipse cx="132" cy="202" rx="18" ry="22" fill="#FEF3C7" stroke="#D97706" strokeWidth="3" />
            <ellipse cx="156" cy="208" rx="18" ry="22" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="3" />
          </g>
        );

      case 'paan_shop':
        return (
          <g>
            <rect width="400" height="300" fill="#ECFDF5" />
            {/* Heart-shaped Green Betel Leaves */}
            <path d="M168 232 C84 190 78 90 168 62 C258 90 252 190 168 232 Z" fill="#16A34A" stroke="#14532D" strokeWidth="6" />
            <line x1="168" y1="68" x2="168" y2="246" stroke="#BBF7D0" strokeWidth="5" strokeLinecap="round" />
            <path d="M254 242 C194 212 190 134 254 114 C318 134 314 212 254 242 Z" fill="#22C55E" stroke="#14532D" strokeWidth="5" />
            <line x1="254" y1="120" x2="254" y2="252" stroke="#DCFCE7" strokeWidth="4" strokeLinecap="round" />
            {/* Brass Bowl with Supari */}
            <path d="M278 214 L356 214 Q348 258 317 258 Q286 258 278 214 Z" fill="#F59E0B" stroke="#92400E" strokeWidth="4" />
            <circle cx="304" cy="206" r="10" fill="#92400E" />
            <circle cx="322" cy="202" r="10" fill="#B45309" />
            <circle cx="336" cy="208" r="9" fill="#78350F" />
          </g>
        );

      case 'cement_shop':
        return (
          <g>
            <rect width="400" height="300" fill="#F1F5F9" />
            {/* Stacked Cement Sacks */}
            <rect x="64" y="170" width="146" height="64" rx="16" fill="#94A3B8" stroke="#334155" strokeWidth="5" />
            <rect x="78" y="106" width="136" height="62" rx="16" fill="#CBD5E1" stroke="#334155" strokeWidth="5" />
            <rect x="92" y="124" width="108" height="24" rx="6" fill="#EA580C" />
            {/* Red Bricks */}
            <rect x="236" y="200" width="108" height="36" rx="5" fill="#DC2626" stroke="#7F1D1D" strokeWidth="4" />
            <rect x="252" y="160" width="108" height="36" rx="5" fill="#B91C1C" stroke="#7F1D1D" strokeWidth="4" />
            {/* Steel Rods (Sariya) */}
            <line x1="230" y1="64" x2="354" y2="128" stroke="#334155" strokeWidth="10" strokeLinecap="round" />
            <line x1="230" y1="86" x2="354" y2="150" stroke="#475569" strokeWidth="10" strokeLinecap="round" />
          </g>
        );

      case 'books_stationery':
        return (
          <g>
            <rect width="400" height="300" fill="#EEF2FF" />
            {/* Stack of Colourful Books */}
            <rect x="66" y="186" width="154" height="44" rx="8" fill="#DC2626" stroke="#7F1D1D" strokeWidth="4" />
            <rect x="76" y="140" width="144" height="44" rx="8" fill="#2563EB" stroke="#1E3A8A" strokeWidth="4" />
            <rect x="86" y="94" width="134" height="44" rx="8" fill="#16A34A" stroke="#14532D" strokeWidth="4" />
            <line x1="88" y1="208" x2="196" y2="208" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
            <line x1="98" y1="162" x2="196" y2="162" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
            {/* School Backpack */}
            <rect x="250" y="92" width="100" height="138" rx="22" fill="#F97316" stroke="#9A3412" strokeWidth="5" />
            <path d="M276 92 Q300 58 324 92" fill="none" stroke="#9A3412" strokeWidth="8" />
            <rect x="268" y="156" width="64" height="54" rx="10" fill="#FDBA74" stroke="#9A3412" strokeWidth="4" />
            {/* Yellow Pencil */}
            <rect x="116" y="54" width="110" height="20" rx="5" fill="#FACC15" stroke="#A16207" strokeWidth="3" />
            <polygon points="226,54 252,64 226,74" fill="#FDE68A" stroke="#A16207" strokeWidth="3" />
          </g>
        );

      case 'jewellery':
        return (
          <g>
            <rect width="400" height="300" fill="#FFFBEB" />
            {/* Gold Necklace */}
            <path d="M98 76 Q200 228 302 76" fill="none" stroke="#F59E0B" strokeWidth="14" strokeLinecap="round" />
            <path d="M114 82 Q200 206 286 82" fill="none" stroke="#FEF08A" strokeWidth="5" strokeDasharray="8 8" />
            {/* Pendant */}
            <polygon points="200,152 228,186 200,224 172,186" fill="#F59E0B" stroke="#B45309" strokeWidth="4" />
            <circle cx="200" cy="186" r="12" fill="#DC2626" />
            {/* Gold Bangles */}
            <circle cx="96" cy="212" r="34" fill="none" stroke="#D97706" strokeWidth="10" />
            <circle cx="304" cy="212" r="34" fill="none" stroke="#F59E0B" strokeWidth="10" />
            {/* Sparkles */}
            <circle cx="136" cy="64" r="6" fill="#F59E0B" />
            <circle cx="268" cy="64" r="6" fill="#F59E0B" />
          </g>
        );

      case 'farming_seeds':
        return (
          <g>
            <rect width="400" height="300" fill="#ECFDF5" />
            <rect x="0" y="226" width="400" height="74" fill="#86EFAC" />
            {/* Green Tractor */}
            <rect x="82" y="138" width="122" height="58" rx="10" fill="#16A34A" stroke="#14532D" strokeWidth="4" />
            <rect x="92" y="88" width="66" height="52" rx="8" fill="#22C55E" stroke="#14532D" strokeWidth="4" />
            <rect x="104" y="98" width="42" height="32" rx="4" fill="#E0F2FE" />
            <rect x="176" y="102" width="12" height="38" rx="4" fill="#334155" />
            <circle cx="110" cy="212" r="36" fill="#0F172A" />
            <circle cx="110" cy="212" r="16" fill="#FACC15" />
            <circle cx="192" cy="224" r="24" fill="#0F172A" />
            <circle cx="192" cy="224" r="10" fill="#FACC15" />
            {/* Seed Sack + Sprouting Leaf */}
            <rect x="252" y="134" width="96" height="104" rx="20" fill="#D97706" stroke="#92400E" strokeWidth="5" />
            <path d="M276 134 L268 106 L332 106 L324 134 Z" fill="#B45309" />
            <path d="M300 206 L300 164" stroke="#FEF08A" strokeWidth="6" strokeLinecap="round" />
            <ellipse cx="284" cy="176" rx="14" ry="8" transform="rotate(-30 284 176)" fill="#4ADE80" />
            <ellipse cx="316" cy="176" rx="14" ry="8" transform="rotate(30 316 176)" fill="#4ADE80" />
          </g>
        );

      case 'auto_parts':
        return (
          <g>
            <rect width="400" height="300" fill="#F8FAFC" />
            {/* Tyre */}
            <circle cx="134" cy="156" r="72" fill="#0F172A" />
            <circle cx="134" cy="156" r="42" fill="#94A3B8" />
            <circle cx="134" cy="156" r="16" fill="#334155" />
            {/* Engine Oil Can */}
            <rect x="234" y="106" width="96" height="122" rx="14" fill="#F59E0B" stroke="#92400E" strokeWidth="5" />
            <rect x="254" y="80" width="32" height="26" rx="5" fill="#DC2626" />
            <path d="M306 106 L332 106 L332 152 L314 152" fill="none" stroke="#92400E" strokeWidth="8" strokeLinecap="round" />
            <path d="M282 142 Q302 172 282 194 Q262 172 282 142 Z" fill="#1E293B" />
          </g>
        );

      case 'utensils_homeware':
        return (
          <g>
            <rect width="400" height="300" fill="#F1F5F9" />
            {/* Pressure Cooker */}
            <rect x="86" y="114" width="138" height="114" rx="18" fill="#CBD5E1" stroke="#475569" strokeWidth="5" />
            <rect x="76" y="100" width="158" height="22" rx="10" fill="#94A3B8" stroke="#334155" strokeWidth="4" />
            <rect x="144" y="72" width="22" height="28" rx="6" fill="#0F172A" />
            <rect x="224" y="112" width="60" height="16" rx="8" fill="#0F172A" />
            {/* Steel Thali & Tumbler */}
            <ellipse cx="304" cy="212" rx="62" ry="20" fill="#E2E8F0" stroke="#475569" strokeWidth="5" />
            <path d="M282 148 L326 148 L318 206 L290 206 Z" fill="#F8FAFC" stroke="#475569" strokeWidth="4" />
          </g>
        );

      case 'toys':
        return (
          <g>
            <rect width="400" height="300" fill="#FEFCE8" />
            {/* Colourful Building Blocks */}
            <rect x="66" y="168" width="66" height="66" rx="10" fill="#EF4444" stroke="#991B1B" strokeWidth="4" />
            <rect x="136" y="168" width="66" height="66" rx="10" fill="#3B82F6" stroke="#1E40AF" strokeWidth="4" />
            <rect x="100" y="98" width="66" height="66" rx="10" fill="#22C55E" stroke="#166534" strokeWidth="4" />
            {/* Cricket Bat & Red Ball */}
            <g transform="rotate(24 282 146)">
              <rect x="272" y="54" width="16" height="58" rx="6" fill="#1E293B" />
              <rect x="256" y="110" width="48" height="122" rx="10" fill="#D97706" stroke="#78350F" strokeWidth="4" />
            </g>
            <circle cx="332" cy="216" r="24" fill="#DC2626" stroke="#7F1D1D" strokeWidth="4" />
            <path d="M312 210 Q332 222 352 210" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeDasharray="4 4" />
          </g>
        );

      case 'brick_kiln_shop':
        return (
          <g>
            <rect width="400" height="300" fill="#FEF3C7" />
            <rect x="0" y="220" width="400" height="80" fill="#D6D3D1" />
            <rect x="64" y="178" width="84" height="38" rx="5" fill="#B91C1C" stroke="#7F1D1D" strokeWidth="4" />
            <rect x="156" y="178" width="84" height="38" rx="5" fill="#C2410C" stroke="#7C2D12" strokeWidth="4" />
            <rect x="248" y="178" width="84" height="38" rx="5" fill="#B91C1C" stroke="#7F1D1D" strokeWidth="4" />
            <rect x="108" y="136" width="84" height="38" rx="5" fill="#DC2626" stroke="#7F1D1D" strokeWidth="4" />
            <rect x="200" y="136" width="84" height="38" rx="5" fill="#EA580C" stroke="#7C2D12" strokeWidth="4" />
            <rect x="154" y="94" width="84" height="38" rx="5" fill="#B91C1C" stroke="#7F1D1D" strokeWidth="4" />
          </g>
        );

      case 'clay_pot_seller':
        return (
          <g>
            <rect width="400" height="300" fill="#FFF7ED" />
            <rect x="0" y="224" width="400" height="76" fill="#E7E5E4" />
            <ellipse cx="140" cy="186" rx="54" ry="48" fill="#C2410C" stroke="#7C2D12" strokeWidth="5" />
            <rect x="116" y="124" width="48" height="22" rx="8" fill="#9A3412" />
            <ellipse cx="266" cy="194" rx="46" ry="40" fill="#EA580C" stroke="#7C2D12" strokeWidth="5" />
            <rect x="246" y="142" width="40" height="20" rx="7" fill="#9A3412" />
            <ellipse cx="204" cy="116" rx="34" ry="30" fill="#B45309" stroke="#78350F" strokeWidth="4" />
          </g>
        );

      case 'water_filter_seller':
        return (
          <g>
            <rect width="400" height="300" fill="#F0F9FF" />
            <rect x="0" y="228" width="400" height="72" fill="#E2E8F0" />
            <rect x="92" y="106" width="96" height="122" rx="22" fill="#38BDF8" stroke="#0369A1" strokeWidth="5" />
            <rect x="122" y="80" width="36" height="28" rx="6" fill="#0284C7" />
            <line x1="96" y1="152" x2="184" y2="152" stroke="#BAE6FD" strokeWidth="6" />
            <line x1="96" y1="184" x2="184" y2="184" stroke="#BAE6FD" strokeWidth="6" />
            <rect x="218" y="106" width="96" height="122" rx="22" fill="#0EA5E9" stroke="#0369A1" strokeWidth="5" />
            <rect x="248" y="80" width="36" height="28" rx="6" fill="#0369A1" />
            <path d="M266 138 Q286 168 266 188 Q246 168 266 138 Z" fill="#E0F2FE" />
          </g>
        );

      case 'goat_herder':
        return (
          <g>
            <rect width="400" height="300" fill="#ECFDF5" />
            <circle cx="332" cy="58" r="26" fill="#FDE047" />
            <rect x="0" y="210" width="400" height="90" fill="#86EFAC" />
            {/* Goat silhouette */}
            <ellipse cx="200" cy="176" rx="58" ry="32" fill="#FFFFFF" stroke="#475569" strokeWidth="5" />
            <circle cx="264" cy="144" r="20" fill="#FFFFFF" stroke="#475569" strokeWidth="5" />
            <path d="M258 124 Q250 104 238 112" fill="none" stroke="#78350F" strokeWidth="6" strokeLinecap="round" />
            <path d="M268 124 Q276 104 288 112" fill="none" stroke="#78350F" strokeWidth="6" strokeLinecap="round" />
            <line x1="166" y1="204" x2="162" y2="246" stroke="#475569" strokeWidth="8" strokeLinecap="round" />
            <line x1="188" y1="206" x2="188" y2="246" stroke="#475569" strokeWidth="8" strokeLinecap="round" />
            <line x1="222" y1="206" x2="222" y2="246" stroke="#475569" strokeWidth="8" strokeLinecap="round" />
            <line x1="242" y1="204" x2="246" y2="246" stroke="#475569" strokeWidth="8" strokeLinecap="round" />
          </g>
        );

      case 'cow_herder':
        return (
          <g>
            <rect width="400" height="300" fill="#FEFCE8" />
            <circle cx="336" cy="56" r="28" fill="#FACC15" />
            <rect x="0" y="212" width="400" height="88" fill="#86EFAC" />
            {/* Desi Cow silhouette */}
            <ellipse cx="196" cy="168" rx="74" ry="40" fill="#FDE68A" stroke="#92400E" strokeWidth="5" />
            <circle cx="278" cy="140" r="24" fill="#FDE68A" stroke="#92400E" strokeWidth="5" />
            <path d="M268 118 Q258 96 244 106" fill="none" stroke="#78350F" strokeWidth="6" strokeLinecap="round" />
            <path d="M286 118 Q296 96 310 106" fill="none" stroke="#78350F" strokeWidth="6" strokeLinecap="round" />
            <line x1="146" y1="202" x2="146" y2="248" stroke="#92400E" strokeWidth="10" strokeLinecap="round" />
            <line x1="176" y1="204" x2="176" y2="248" stroke="#92400E" strokeWidth="10" strokeLinecap="round" />
            <line x1="226" y1="204" x2="226" y2="248" stroke="#92400E" strokeWidth="10" strokeLinecap="round" />
            <line x1="252" y1="200" x2="252" y2="248" stroke="#92400E" strokeWidth="10" strokeLinecap="round" />
          </g>
        );

      case 'lawyer':
        return (
          <g>
            <rect width="400" height="300" fill="#F8FAFC" />
            <rect x="0" y="210" width="400" height="90" fill="#78350F" />
            <rect x="0" y="210" width="400" height="10" fill="#92400E" />
            {/* Brass Scales of Justice */}
            <rect x="194" y="68" width="12" height="142" rx="4" fill="#B45309" />
            <rect x="156" y="202" width="88" height="16" rx="6" fill="#92400E" />
            <rect x="114" y="84" width="172" height="10" rx="5" fill="#D97706" />
            <circle cx="200" cy="70" r="10" fill="#F59E0B" />
            <line x1="126" y1="94" x2="106" y2="150" stroke="#92400E" strokeWidth="3" />
            <line x1="126" y1="94" x2="146" y2="150" stroke="#92400E" strokeWidth="3" />
            <path d="M96 150 Q126 174 156 150 Z" fill="#F59E0B" stroke="#92400E" strokeWidth="3" />
            <line x1="274" y1="94" x2="254" y2="150" stroke="#92400E" strokeWidth="3" />
            <line x1="274" y1="94" x2="294" y2="150" stroke="#92400E" strokeWidth="3" />
            <path d="M244 150 Q274 174 304 150 Z" fill="#F59E0B" stroke="#92400E" strokeWidth="3" />
            {/* Stack of Law Books */}
            <rect x="34" y="176" width="96" height="20" rx="4" fill="#1E293B" stroke="#0F172A" strokeWidth="2.5" />
            <rect x="42" y="196" width="92" height="20" rx="4" fill="#7F1D1D" stroke="#450A0A" strokeWidth="2.5" />
            {/* Wooden Gavel */}
            <rect x="292" y="182" width="66" height="18" rx="4" fill="#92400E" />
            <rect x="318" y="164" width="14" height="52" rx="4" fill="#451A03" />
          </g>
        );

      case 'sf_poha':
        /* Warm authentic Indian Kanda-Poha steel plate garnished with sev, peanuts, coriander & lemon (ZERO text) */
        return (
          <g>
            <rect width="400" height="300" fill="#FEF3C7" />
            {/* Warm Wooden Counter Top */}
            <rect x="0" y="196" width="400" height="104" fill="#B45309" />
            <rect x="0" y="196" width="400" height="12" fill="#92400E" />
            {/* Steaming Chai Kulhad in soft background */}
            <path d="M312 108 L356 108 L350 166 L318 166 Z" fill="#C2410C" stroke="#7C2D12" strokeWidth="3.5" />
            <ellipse cx="334" cy="110" rx="22" ry="6" fill="#FDE68A" />
            <path d="M326 94 Q322 82 328 72" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" opacity="0.7" />
            <path d="M342 92 Q346 80 340 70" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" opacity="0.7" />
            {/* Gleaming Stainless Steel Plate */}
            <ellipse cx="192" cy="192" rx="134" ry="72" fill="#94A3B8" />
            <ellipse cx="192" cy="186" rx="130" ry="68" fill="#E2E8F0" stroke="#64748B" strokeWidth="4" />
            <ellipse cx="192" cy="186" rx="108" ry="54" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="2.5" />
            {/* Golden Turmeric Flattened Rice (Poha) Mound */}
            <ellipse cx="188" cy="184" rx="94" ry="44" fill="#FACC15" />
            <ellipse cx="184" cy="176" rx="82" ry="34" fill="#FDE047" />
            {/* Poha Texture Flakes */}
            <g fill="#EAB308" opacity="0.75">
              <ellipse cx="144" cy="172" rx="11" ry="5" />
              <ellipse cx="176" cy="162" rx="12" ry="5" />
              <ellipse cx="212" cy="168" rx="11" ry="5" />
              <ellipse cx="236" cy="182" rx="10" ry="5" />
              <ellipse cx="152" cy="196" rx="12" ry="5" />
              <ellipse cx="194" cy="202" rx="13" ry="5" />
              <ellipse cx="222" cy="196" rx="10" ry="5" />
              <ellipse cx="128" cy="186" rx="10" ry="5" />
            </g>
            {/* Golden Crispy Sev Garnish */}
            <g stroke="#D97706" strokeWidth="3.5" strokeLinecap="round">
              <line x1="154" y1="166" x2="174" y2="174" />
              <line x1="166" y1="158" x2="188" y2="164" />
              <line x1="184" y1="168" x2="206" y2="160" />
              <line x1="196" y1="178" x2="218" y2="172" />
              <line x1="160" y1="184" x2="184" y2="180" />
              <line x1="176" y1="192" x2="198" y2="186" />
              <line x1="202" y1="188" x2="220" y2="184" />
            </g>
            {/* Roasted Peanuts */}
            <g fill="#92400E">
              <ellipse cx="136" cy="176" rx="7" ry="4.5" transform="rotate(-18 136 176)" />
              <ellipse cx="228" cy="174" rx="7" ry="4.5" transform="rotate(22 228 174)" />
              <ellipse cx="168" cy="198" rx="6.5" ry="4" transform="rotate(12 168 198)" />
              <ellipse cx="214" cy="196" rx="6.5" ry="4" transform="rotate(-14 214 196)" />
              <ellipse cx="192" cy="156" rx="6.5" ry="4" />
            </g>
            {/* Fresh Green Coriander Leaves & Chopped Onion / Pomegranate */}
            <g fill="#15803D">
              <circle cx="174" cy="172" r="5" />
              <circle cx="198" cy="166" r="5" />
              <circle cx="186" cy="184" r="5.5" />
              <circle cx="152" cy="180" r="4.5" />
              <circle cx="210" cy="182" r="4.5" />
            </g>
            <g fill="#DC2626">
              <circle cx="164" cy="178" r="3" />
              <circle cx="192" cy="174" r="3" />
              <circle cx="204" cy="168" r="2.8" />
              <circle cx="180" cy="190" r="3" />
            </g>
            <g fill="#F8FAFC" opacity="0.9">
              <rect x="142" y="186" width="6" height="5" rx="1.5" />
              <rect x="218" y="186" width="6" height="5" rx="1.5" />
              <rect x="178" y="160" width="5" height="5" rx="1.5" />
            </g>
            {/* Fresh Yellow Lemon Wedge on Plate Rim */}
            <path d="M254 194 A24 24 0 0 1 286 210 L262 214 Z" fill="#FACC15" stroke="#CA8A04" strokeWidth="3" />
            <path d="M258 198 A17 17 0 0 1 278 208 L262 211 Z" fill="#FEF9C3" />
            {/* Steel Spoon */}
            <path d="M54 228 L112 204" stroke="#64748B" strokeWidth="7" strokeLinecap="round" />
            <ellipse cx="116" cy="202" rx="14" ry="8" transform="rotate(-22 116 202)" fill="#CBD5E1" stroke="#64748B" strokeWidth="3" />
          </g>
        );

      case 'street_food':
      case 'khana_peena_hotel':
        return (
          <g>
            <rect width="400" height="300" fill="#FFF7ED" />
            <rect x="0" y="200" width="400" height="100" fill="#9A3412" />
            {/* Steel Thali Plate */}
            <ellipse cx="200" cy="182" rx="126" ry="68" fill="#CBD5E1" stroke="#475569" strokeWidth="4" />
            <ellipse cx="200" cy="182" rx="108" ry="56" fill="#F8FAFC" />
            {/* Three Curry Bowls (Katori) */}
            <circle cx="152" cy="154" r="22" fill="#E2E8F0" stroke="#64748B" strokeWidth="3" />
            <circle cx="152" cy="154" r="16" fill="#F59E0B" />
            <circle cx="202" cy="146" r="22" fill="#E2E8F0" stroke="#64748B" strokeWidth="3" />
            <circle cx="202" cy="146" r="16" fill="#DC2626" />
            <circle cx="252" cy="154" r="22" fill="#E2E8F0" stroke="#64748B" strokeWidth="3" />
            <circle cx="252" cy="154" r="16" fill="#16A34A" />
            {/* Hot Rotis & Rice */}
            <ellipse cx="166" cy="206" rx="34" ry="20" fill="#FDE68A" stroke="#B45309" strokeWidth="3" />
            <ellipse cx="238" cy="204" rx="32" ry="18" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="2.5" />
          </g>
        );

      default:
        /* Clean Local Shopfront Illustration for any Custom/New Category */
        return (
          <g>
            <rect width="400" height="300" fill="#ECFDF5" />
            {/* Shop Awning */}
            <path d="M64 114 L82 64 L318 64 L336 114 Z" fill="#059669" />
            <path d="M110 114 L120 64 L164 64 L160 114 Z" fill="#FFFFFF" />
            <path d="M240 114 L236 64 L280 64 L290 114 Z" fill="#FFFFFF" />
            {/* Shop Building */}
            <rect x="78" y="114" width="244" height="134" rx="8" fill="#FFFFFF" stroke="#065F46" strokeWidth="5" />
            {/* Display Window & Door */}
            <rect x="100" y="138" width="112" height="72" rx="8" fill="#FEF3C7" stroke="#D97706" strokeWidth="4" />
            <circle cx="132" cy="184" r="16" fill="#EF4444" />
            <circle cx="164" cy="182" r="16" fill="#22C55E" />
            <rect x="184" y="164" width="18" height="34" rx="4" fill="#2563EB" />
            <rect x="234" y="138" width="66" height="110" rx="6" fill="#047857" />
            <circle cx="248" cy="196" r="5" fill="#FDE047" />
          </g>
        );
    }
  };

  return (
    <svg
      viewBox="0 0 400 300"
      role="img"
      aria-hidden="true"
      className={className}
      preserveAspectRatio="xMidYMid slice"
    >
      {renderScene()}
    </svg>
  );
};
