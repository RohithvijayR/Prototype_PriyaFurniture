import { CatalogueProduct } from '../../types/catalogue';

const SOFA_CUSTOMISATION_STANDARD = [
  'Upholstery fabric, velvet, or leatherette colour customized to interior theme',
  'Available in custom seating configurations (1-seater, 2-seater, 3-seater, or 3+1+1 set)',
  'Overall length, depth, and cushion firmness tailored on quotation',
];

const SOFA_CUSTOMISATION_SET = [
  'Upholstery colour and fabric/leatherette finish customized on order',
  'Flexible set combinations (3+1, 3+2, 3+1+1, or individual units)',
  'Dimensions and cushion density tailored to room or lounge layout',
];

const SOFA_CUSTOMISATION_ACCENT = [
  'Upholstery colour and texture customized to client palette',
  'Available as single statement piece or matched pairs for lounges and receptions',
  'Leg finish and cushion firmness tailored on quotation',
];

const SOFA_CUSTOMISATION_SECTIONAL = [
  'Left-hand or right-hand chaise orientation customized to floor plan',
  'Upholstery colour, piping accent, and throw cushion fabric customized on order',
  'Custom sectional lengths and corner layouts manufactured to specification',
];

export const SOFA_PRODUCTS: CatalogueProduct[] = [
  {
    id: 'sofas-pf-001',
    slug: 'sofas-pf-001',
    productCode: 'PF 001',
    name: 'Classic Chesterfield 3-Seater Sofa — PF 001',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    featured: true,
    description:
      'Timeless 3-seater Chesterfield sofa handcrafted with deep diamond button tufting across the rolled backrest and scrolled arms, three boxed seat cushions, and optional antique brass or metallic nailhead trim. Shown across 7 real workshop upholstery colours.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-001.jpg',
        alt: 'Priya Furniture PF 001 Classic Chesterfield 3-Seater Sofa in Cognac Tan leatherette',
        caption: 'PF 001 — Cognac Tan leatherette with antique brass nailhead trim.',
      },
      {
        url: '/assets/catalogue/sofas/pf-007.jpg',
        alt: 'Priya Furniture PF 001 Classic Chesterfield 3-Seater Sofa in Espresso Brown leatherette',
        caption: 'PF 001 — Espresso Brown leatherette with silver nailhead trim.',
      },
      {
        url: '/assets/catalogue/sofas/pf-008.jpg',
        alt: 'Priya Furniture PF 001 Classic Chesterfield 3-Seater Sofa in Jet Black leatherette',
        caption: 'PF 001 — Jet Black leatherette with antique brass nailhead trim.',
      },
      {
        url: '/assets/catalogue/sofas/pf-009.jpg',
        alt: 'Priya Furniture PF 001 Classic Chesterfield 3-Seater Sofa in Aqua Blue leatherette',
        caption: 'PF 001 — Aqua Blue leatherette with brass nailhead arm borders.',
      },
      {
        url: '/assets/catalogue/sofas/pf-010.jpg',
        alt: 'Priya Furniture PF 001 Classic Chesterfield 3-Seater Sofa in Deep Teal leatherette',
        caption: 'PF 001 — Deep Teal leatherette with brass nailhead accents.',
      },
      {
        url: '/assets/catalogue/sofas/pf-011.jpg',
        alt: 'Priya Furniture PF 001 Classic Chesterfield 3-Seater Sofa in Petrol Blue leatherette',
        caption: 'PF 001 — Petrol Blue leatherette with clean piped scrolled arms.',
      },
      {
        url: '/assets/catalogue/sofas/pf-012.jpg',
        alt: 'Priya Furniture PF 001 Classic Chesterfield 3-Seater Sofa in Wine Burgundy leatherette',
        caption: 'PF 001 — Wine Burgundy leatherette with tufted lower apron.',
      },
    ],
    colorVariants: [
      { id: 'cognac-tan', name: 'Cognac Tan', swatchHex: '#B5652E', imageIndex: 0 },
      { id: 'espresso-brown', name: 'Espresso Brown', swatchHex: '#3E2421', imageIndex: 1 },
      { id: 'jet-black', name: 'Jet Black', swatchHex: '#1F2328', imageIndex: 2 },
      { id: 'aqua-blue', name: 'Aqua Blue', swatchHex: '#3B8EA5', imageIndex: 3 },
      { id: 'deep-teal', name: 'Deep Teal', swatchHex: '#0E7C7B', imageIndex: 4 },
      { id: 'petrol-blue', name: 'Petrol Blue', swatchHex: '#155E75', imageIndex: 5 },
      { id: 'wine-burgundy', name: 'Wine Burgundy', swatchHex: '#7A3042', imageIndex: 6 },
    ],
    features: [
      'Deep hand-pulled diamond button tufting across backrest and rolled arms',
      'Three supportive high-density boxed seat cushions over a tufted lower rail',
      'Available with antique brass nailheads, silver studs, or clean piped arm facings',
      'Heavy-duty seasoned hardwood internal frame built for commercial and residential spaces',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater (1-Seater & 2-Seater on request)' },
      { label: 'Style', value: 'Classic Chesterfield · Rolled Arm' },
      { label: 'Shown Colour Options', value: '7 Leatherette Shades (Custom Shades Available)' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-002',
    slug: 'sofas-pf-002',
    productCode: 'PF 002',
    name: 'Curved-Back Crystal-Button 3-Seater Lounge Sofa — PF 002',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    featured: true,
    description:
      'Signature commercial and residential 3-seater lounge sofa featuring a sweeping contoured backrest with six recessed crystal buttons, sculpted studded curved front arm panels, and a seamless bench seat. Preview 10 popular monochrome and two-tone finishes.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-045.jpg',
        alt: 'Priya Furniture PF 002 Curved-Back 3-Seater Sofa in Royal Blue with Beige arm panels',
        caption: 'PF 002 — Royal Blue leatherette with curved beige arm panels.',
      },
      {
        url: '/assets/catalogue/sofas/pf-047.jpg',
        alt: 'Priya Furniture PF 002 Curved-Back 3-Seater Sofa in Royal Blue and Black two-tone',
        caption: 'PF 002 — Royal Blue woven fabric paired with black leatherette outer frame.',
      },
      {
        url: '/assets/catalogue/sofas/pf-049.jpg',
        alt: 'Priya Furniture PF 002 Curved-Back 3-Seater Sofa in Peacock Teal and Charcoal two-tone',
        caption: 'PF 002 — Peacock Teal and Charcoal two-tone fabric finish.',
      },
      {
        url: '/assets/catalogue/sofas/pf-050.jpg',
        alt: 'Priya Furniture PF 002 Curved-Back 3-Seater Sofa in Navy Blue and Cream two-tone',
        caption: 'PF 002 — Navy Blue and Cream two-tone fabric finish.',
      },
      {
        url: '/assets/catalogue/sofas/pf-051.jpg',
        alt: 'Priya Furniture PF 002 Curved-Back 3-Seater Sofa in Chocolate Brown and Beige two-tone',
        caption: 'PF 002 — Chocolate Brown and Beige two-tone fabric finish.',
      },
      {
        url: '/assets/catalogue/sofas/pf-052.jpg',
        alt: 'Priya Furniture PF 002 Curved-Back 3-Seater Sofa in Royal Purple and Light Grey chenille',
        caption: 'PF 002 — Royal Purple and Light Grey two-tone chenille finish.',
      },
      {
        url: '/assets/catalogue/sofas/pf-053.jpg',
        alt: 'Priya Furniture PF 002 Curved-Back 3-Seater Sofa in Burnt Orange and Black two-tone',
        caption: 'PF 002 — Burnt Orange and Black two-tone fabric with contrast side piping.',
      },
      {
        url: '/assets/catalogue/sofas/pf-054.jpg',
        alt: 'Priya Furniture PF 002 Curved-Back 3-Seater Sofa in Dark Espresso leatherette',
        caption: 'PF 002 — Dark Espresso monochrome executive leatherette.',
      },
      {
        url: '/assets/catalogue/sofas/pf-055.jpg',
        alt: 'Priya Furniture PF 002 Curved-Back 3-Seater Sofa in Crimson Maroon leatherette',
        caption: 'PF 002 — Crimson Maroon full leatherette finish.',
      },
      {
        url: '/assets/catalogue/sofas/pf-056.jpg',
        alt: 'Priya Furniture PF 002 Curved-Back 3-Seater Sofa in Plum Wine leatherette',
        caption: 'PF 002 — Plum Wine leatherette with studded curved arm panels.',
      },
    ],
    colorVariants: [
      { id: 'royal-blue-beige', name: 'Royal Blue & Beige', swatchHex: '#1E40AF', secondarySwatchHex: '#D6C3A5', imageIndex: 0 },
      { id: 'royal-blue-black', name: 'Royal Blue & Black', swatchHex: '#1D4ED8', secondarySwatchHex: '#1F2328', imageIndex: 1 },
      { id: 'peacock-teal-charcoal', name: 'Peacock Teal & Charcoal', swatchHex: '#0E7490', secondarySwatchHex: '#374151', imageIndex: 2 },
      { id: 'navy-cream', name: 'Navy Blue & Cream', swatchHex: '#1E3A8A', secondarySwatchHex: '#E5DDD0', imageIndex: 3 },
      { id: 'chocolate-beige', name: 'Chocolate Brown & Beige', swatchHex: '#4A2C2A', secondarySwatchHex: '#D9C3A3', imageIndex: 4 },
      { id: 'purple-light-grey', name: 'Royal Purple & Light Grey', swatchHex: '#581C87', secondarySwatchHex: '#CBD5E1', imageIndex: 5 },
      { id: 'burnt-orange-black', name: 'Burnt Orange & Black', swatchHex: '#C2592B', secondarySwatchHex: '#1F2328', imageIndex: 6 },
      { id: 'dark-espresso', name: 'Dark Espresso', swatchHex: '#3B2621', imageIndex: 7 },
      { id: 'crimson-maroon', name: 'Crimson Maroon', swatchHex: '#881337', imageIndex: 8 },
      { id: 'plum-wine', name: 'Plum Wine', swatchHex: '#6B2141', imageIndex: 9 },
    ],
    features: [
      'Contoured sweeping backrest detailed with six recessed crystal buttons',
      'Sculpted studded curved front arm panels in matching or contrasting tones',
      'Seamless full-width high-density bench cushion engineered for waiting lounges',
      'Available in woven fabric, chenille, wipe-clean leatherette, or dual-material builds',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater (Matching 1-Seater & 3+1+1 Available)' },
      { label: 'Style', value: 'Curved-Back Crystal-Button Commercial Lounge' },
      { label: 'Shown Colour Options', value: '10 Monochrome & Two-Tone Finishes' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-003',
    slug: 'sofas-pf-003',
    productCode: 'PF 003',
    name: 'Vertical Channel-Tufted Tuxedo 3-Seater Sofa — PF 003',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    featured: true,
    description:
      'Architectural tuxedo 3-seater sofa featuring level backrest and arm height, continuous vertical fluted channel tufting wrapping the interior perimeter, and a crisp single-bench seat cushion. Preview in Ivory and Ocean Blue textured leatherette.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-005.jpg',
        alt: 'Priya Furniture PF 003 Vertical Channel-Tufted Tuxedo 3-Seater Sofa in Ivory leatherette',
        caption: 'PF 003 — Ivory matte leatherette tuxedo 3-seater with vertical inner channels.',
      },
      {
        url: '/assets/catalogue/sofas/pf-016.jpg',
        alt: 'Priya Furniture PF 003 Vertical Channel-Tufted Tuxedo 3-Seater Sofa in Ocean Blue textured leatherette',
        caption: 'PF 003 — Ocean Blue textured leatherette tuxedo 3-seater.',
      },
    ],
    colorVariants: [
      { id: 'ivory', name: 'Ivory Leatherette', swatchHex: '#EAE3D5', imageIndex: 0 },
      { id: 'ocean-blue', name: 'Ocean Blue Leatherette', swatchHex: '#0E6B8A', imageIndex: 1 },
    ],
    features: [
      'Tailored tuxedo silhouette with flush arm-to-back height',
      'Continuous vertical fluted channel stitching across inner back and arm walls',
      'Clean single-piece bench cushion ideal for reception lobbies and executive lounges',
      'Commercial-grade wipe-clean leatherette upholstery',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater' },
      { label: 'Style', value: 'Modern Tuxedo · Vertical Channel-Tufted' },
      { label: 'Shown Colour Options', value: 'Ivory & Ocean Blue Leatherette' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-004',
    slug: 'sofas-pf-004',
    productCode: 'PF 004',
    name: 'Modern Box-Arm Vertical Channel-Back 3-Seater Sofa — PF 004',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    featured: true,
    description:
      'Contemporary square-arm 3-seater sofa distinguished by plush vertical fluted channel-stitched backrest panels, slim tailored box arms maximizing seating width, and a clean bench cushion. Shown in Deep Teal Velvet, Dusty Rose Velvet, and Mocha Suede.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-013.jpg',
        alt: 'Priya Furniture PF 004 Box-Arm Vertical Channel-Back 3-Seater Sofa in Deep Teal Velvet',
        caption: 'PF 004 — Deep Teal Velvet with elevated metallic corner legs.',
      },
      {
        url: '/assets/catalogue/sofas/pf-014.jpg',
        alt: 'Priya Furniture PF 004 Box-Arm Vertical Channel-Back 3-Seater Sofa in Dusty Rose Velvet',
        caption: 'PF 004 — Dusty Rose / Mauve Velvet finish for boutique interiors.',
      },
      {
        url: '/assets/catalogue/sofas/pf-015.jpg',
        alt: 'Priya Furniture PF 004 Box-Arm Vertical Channel-Back 3-Seater Sofa in Mocha Caramel Suede',
        caption: 'PF 004 — Warm Mocha Caramel Suede finish.',
      },
    ],
    colorVariants: [
      { id: 'deep-teal-velvet', name: 'Deep Teal Velvet', swatchHex: '#135D73', imageIndex: 0 },
      { id: 'dusty-rose-velvet', name: 'Dusty Rose Velvet', swatchHex: '#9E5B6E', imageIndex: 1 },
      { id: 'mocha-suede', name: 'Mocha Caramel Suede', swatchHex: '#8C6247', imageIndex: 2 },
    ],
    features: [
      'Fine vertical fluted channel stitching across full backrest height',
      'Crisp square box armrests offering sleek contemporary lines',
      'Supportive single-piece bench seat built with high-resilience foam',
      'Choice of lush velvet or brushed suede upholstery in custom shades',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater' },
      { label: 'Style', value: 'Modern Box-Arm · Vertical Channel Back' },
      { label: 'Shown Colour Options', value: 'Deep Teal Velvet, Dusty Rose Velvet, Mocha Suede' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-005',
    slug: 'sofas-pf-005',
    productCode: 'PF 005',
    name: 'Charcoal Velvet L-Shaped Sectional Lounger — PF 005',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    featured: true,
    description:
      'Spacious L-shaped sectional lounger upholstered in soft charcoal grey velvet with biscuit-grid seat and back tufting, contrasting golden-yellow arm piping, and an extended chaise lounge section.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-002.jpg',
        alt: 'Priya Furniture PF 005 charcoal grey velvet L-shaped sectional lounger sofa with dimensions 101.5 in width and 60 in chaise depth',
        caption: 'PF 005 — L-shaped velvet sectional lounger (101.5 in W × 60 in L chaise × 34 in D × 33 in H).',
      },
    ],
    features: [
      'Generous L-shaped layout with full-length chaise lounger',
      'Square grid-tufted seat deck and plush segmented back cushions',
      'Flared armrests finished with contrast yellow piping accents',
      'Includes coordinated decorative accent throw cushions',
    ],
    specifications: [
      { label: 'Overall Width', value: '101.5 in' },
      { label: 'Chaise Depth', value: '60 in' },
      { label: 'Seat Depth × Height', value: '34 in D × 33 in H' },
      { label: 'Upholstery Shown', value: 'Charcoal Grey Velvet with Yellow Piping' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_SECTIONAL,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-006',
    slug: 'sofas-pf-006',
    productCode: 'PF 006',
    name: 'Teal Woven Pull-Out 3-Seater Sofa-cum-Bed — PF 006',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    featured: true,
    description:
      'Dual-purpose 3-seater sofa-cum-bed upholstered in textured teal woven fabric with biscuit-tufted seating, tapered arms, striped bolster pillows, and a smooth pull-out trundle sleeping deck.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-004.jpg',
        alt: 'Priya Furniture PF 006 teal woven-fabric 3-seater sofa-cum-bed in closed seating position',
        caption: 'PF 006 — Closed 3-seater lounge configuration with striped back cushions.',
      },
      {
        url: '/assets/catalogue/sofas/pf-004-2.jpg',
        alt: 'Priya Furniture PF 006 teal woven-fabric sofa-cum-bed with pull-out bed extended',
        caption: 'PF 006 — Pull-out bed deck extended via integrated fabric pull handle.',
      },
    ],
    features: [
      'Converts effortlessly from 3-seater sofa to full sleeping deck',
      'Integrated front fabric pull loop for smooth trundle extension',
      'Grid-tufted high-resilience foam deck prevents sagging',
      'Includes two coordinated striped backrest pillows',
    ],
    specifications: [
      { label: 'Seating / Function', value: '3-Seater Convertible Pull-Out Sofa-cum-Bed' },
      { label: 'Upholstery Shown', value: 'Teal Textured Woven Fabric' },
      { label: 'Mechanism', value: 'Slide-Out Trundle Deck with Pull Strap' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-007',
    slug: 'sofas-pf-007',
    productCode: 'PF 007',
    name: 'Royal Blue Velvet Quilted 3-Seater Sofa with Ottomans — PF 007',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Contemporary royal blue velvet 3-seater lounge sofa detailed with diamond-quilted exterior side panels, gold contrast piping, horizontal seat channelling, three striped cushions, and two matching cube ottomans.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-003.jpg',
        alt: 'Priya Furniture PF 007 royal blue velvet 3-seater sofa with diamond-quilted arms, gold piping, and two matching cube ottomans',
        caption: 'PF 007 — Diamond-quilted royal blue velvet 3-seater paired with two cube ottomans.',
      },
    ],
    features: [
      'Diamond-quilted outer side panels with metallic gold piping',
      'Channel-stitched bench seat cushion for modern support',
      'Supplied with three matching gold-striped throw cushions',
      'Includes two coordinated upholstered cube ottoman poufs',
    ],
    specifications: [
      { label: 'Configuration', value: '3-Seater Sofa + 2 Cube Ottomans' },
      { label: 'Style', value: 'Contemporary Velvet · Quilted Exterior' },
      { label: 'Upholstery Shown', value: 'Royal Blue Velvet with Gold Piping' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_SET,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-008',
    slug: 'sofas-pf-008',
    productCode: 'PF 008',
    name: 'Espresso Modern Square-Arm 3+1 Sofa Set — PF 008',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Clean-lined espresso brown 3+1 sofa set featuring tailored track arms, compact 28.5-inch depth ideal for offices, studios, and modern apartments, and elevated tapered block feet.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-006.jpg',
        alt: 'Priya Furniture PF 008 espresso brown 3+1 modern square-arm sofa set with exact dimensions',
        caption: 'PF 008 — 3-Seater (69 in W × 28.5 in D × 30 in H) and 1-Seater (30.5 in W × 28.5 in D × 30 in H).',
      },
    ],
    features: [
      'Matched 3-seater sofa and 1-seater armchair configuration',
      'Space-efficient 28.5-inch depth tailored for commercial lounges and compact rooms',
      'Crisp box-arm geometry with raised dark wood block legs',
      'Supplied with contrasting accent cushions',
    ],
    specifications: [
      { label: 'Configuration', value: '3+1 Sofa Set (4-Seater)' },
      { label: '3-Seater Dimensions', value: '69 in W × 28.5 in D × 30 in H' },
      { label: '1-Seater Dimensions', value: '30.5 in W × 28.5 in D × 30 in H' },
      { label: 'Upholstery Shown', value: 'Espresso Dark Brown Suede Fabric' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_SET,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-009',
    slug: 'sofas-pf-009',
    productCode: 'PF 009',
    name: 'Plush Pillow-Arm 3-Seater Lounge Sofa — PF 009',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Generously cushioned 3-seater lounge sofa built with three sculpted two-tier lumbar and upper backrest pillows, overstuffed rounded pillow armrests, studded curved front arm facings, and three domed seat cushions. Preview across 3 rich finishes.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-042.jpg',
        alt: 'Priya Furniture PF 009 Plush Pillow-Arm 3-Seater Sofa in Wine Maroon leatherette',
        caption: 'PF 009 — Wine Maroon leatherette with studded curved arm fronts.',
      },
      {
        url: '/assets/catalogue/sofas/pf-043.jpg',
        alt: 'Priya Furniture PF 009 Plush Pillow-Arm 3-Seater Sofa in Deep Burgundy chenille fabric',
        caption: 'PF 009 — Deep Burgundy chenille fabric with brass-studded arm panels.',
      },
      {
        url: '/assets/catalogue/sofas/pf-041.jpg',
        alt: 'Priya Furniture PF 009 Plush Pillow-Arm 3-Seater Sofa in Cinnamon Brown leatherette',
        caption: 'PF 009 — Cinnamon Brown matte leatherette finish.',
      },
    ],
    colorVariants: [
      { id: 'wine-maroon-leatherette', name: 'Wine Maroon Leatherette', swatchHex: '#6D2337', imageIndex: 0 },
      { id: 'deep-burgundy-chenille', name: 'Deep Burgundy Chenille', swatchHex: '#4E1E28', imageIndex: 1 },
      { id: 'cinnamon-brown-leatherette', name: 'Cinnamon Brown Leatherette', swatchHex: '#8E5346', imageIndex: 2 },
    ],
    features: [
      'Ergonomic two-tier pillow backrest cradling both lumbar and shoulder zones',
      'Generously overstuffed rounded pillow armrests for sink-in lounge comfort',
      'Decorative curved front arm panels accented with brass studs',
      'Available in supple leatherette or soft textured chenille upholstery',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater (3+1+1 Set Available)' },
      { label: 'Style', value: 'Plush Pillow-Arm · High-Comfort Lounge' },
      { label: 'Shown Colour Options', value: 'Wine Maroon, Deep Burgundy Chenille, Cinnamon Brown' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-010',
    slug: 'sofas-pf-010',
    productCode: 'PF 010',
    name: 'Modern Square-Arm Crystal-Button 3-Seater Sofa — PF 010',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Tailored commercial-grade leatherette 3-seater square-arm sofa featuring a two-row vertical grid-tufted backrest accented with recessed crystal buttons along the centre seam. Shown in Crimson Red and Burgundy Wine.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-030.jpg',
        alt: 'Priya Furniture PF 010 Modern Square-Arm Crystal-Button 3-Seater Sofa in Crimson Red leatherette',
        caption: 'PF 010 — Crimson Red leatherette with crystal-button grid backrest.',
      },
      {
        url: '/assets/catalogue/sofas/pf-029.jpg',
        alt: 'Priya Furniture PF 010 Modern Square-Arm Crystal-Button 3-Seater Sofa in Burgundy Wine leatherette',
        caption: 'PF 010 — Burgundy Wine leatherette with segmented 3-seat cushions.',
      },
    ],
    colorVariants: [
      { id: 'crimson-red', name: 'Crimson Red', swatchHex: '#C81E2B', imageIndex: 0 },
      { id: 'burgundy-wine', name: 'Burgundy Wine', swatchHex: '#7D2944', imageIndex: 1 },
    ],
    features: [
      'Structured vertical-grid backrest accented with centered crystal buttons',
      'Crisp square track armrests engineered for offices, studios, and waiting rooms',
      'High-density foam seating built for daily commercial traffic',
      'Easy-clean stain-resistant leatherette upholstery',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater' },
      { label: 'Style', value: 'Modern Square-Arm · Crystal-Button Back' },
      { label: 'Shown Colour Options', value: 'Crimson Red & Burgundy Wine Leatherette' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-011',
    slug: 'sofas-pf-011',
    productCode: 'PF 011',
    name: 'Minimalist Square-Arm Bench-Seat 3-Seater Sofa — PF 011',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Streamlined minimalist 3-seater waiting and reception sofa with crisp square track arms, a clean uninterrupted backrest, and a firm single-bench seat cushion. Shown in Warm Beige Woven Fabric and Bright Mustard Yellow Leatherette.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-025.jpg',
        alt: 'Priya Furniture PF 011 Minimalist Square-Arm 3-Seater Sofa in Warm Beige woven fabric',
        caption: 'PF 011 — Warm Beige textured woven fabric finish.',
      },
      {
        url: '/assets/catalogue/sofas/pf-028.jpg',
        alt: 'Priya Furniture PF 011 Minimalist Square-Arm 3-Seater Sofa in Mustard Yellow leatherette',
        caption: 'PF 011 — Bright Mustard Yellow wipe-clean leatherette finish.',
      },
    ],
    colorVariants: [
      { id: 'warm-beige-fabric', name: 'Warm Beige Fabric', swatchHex: '#C8A67D', imageIndex: 0 },
      { id: 'mustard-yellow-leatherette', name: 'Mustard Yellow Leatherette', swatchHex: '#E5C11A', imageIndex: 1 },
    ],
    features: [
      'Clean architectural silhouette with zero visual clutter',
      'Single-bench high-density seat maximizes seating flexibility in waiting lounges',
      'Compact square track arms fit effortlessly into clinics, offices, and studios',
      'Available in breathable woven fabric or wipe-clean commercial leatherette',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater' },
      { label: 'Style', value: 'Minimalist Commercial · Bench Seat' },
      { label: 'Shown Colour Options', value: 'Warm Beige Fabric & Mustard Yellow Leatherette' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-012',
    slug: 'sofas-pf-012',
    productCode: 'PF 012',
    name: 'Asymmetrical Velvet Chaise Lounge Diwan — PF 012',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Graceful asymmetrical chaise lounge diwan designed with a sweeping scrolled high backrest on one end, a low studded side arm topped with a cylindrical bolster on the other, and a matching throw cushion. Shown in Smoked Grey and Two-Tone Emerald & Grey Velvet.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-038.jpg',
        alt: 'Priya Furniture PF 012 Asymmetrical Velvet Chaise Lounge Diwan in Smoked Grey',
        caption: 'PF 012 — Smoked Grey monochrome velvet chaise lounge diwan.',
      },
      {
        url: '/assets/catalogue/sofas/pf-039.jpg',
        alt: 'Priya Furniture PF 012 Asymmetrical Velvet Chaise Lounge Diwan in Emerald Green and Light Grey two-tone',
        caption: 'PF 012 — Two-tone Emerald Green and Light Grey velvet chaise lounge diwan.',
      },
    ],
    colorVariants: [
      { id: 'smoked-grey', name: 'Smoked Grey Velvet', swatchHex: '#7C797B', imageIndex: 0 },
      { id: 'emerald-light-grey', name: 'Emerald & Light Grey Velvet', swatchHex: '#057A4B', secondarySwatchHex: '#9CA3AF', imageIndex: 1 },
    ],
    features: [
      'Sweeping asymmetrical silhouette ideal for foyers, suites, and living rooms',
      'Includes matching cylindrical side bolster and decorative accent pillow',
      'Studded decorative front arm profiles over a solid hardwood frame',
      'Available in monochrome or two-tone velvet colour combinations',
    ],
    specifications: [
      { label: 'Type', value: 'Chaise Lounge / Diwan Sofa' },
      { label: 'Style', value: 'Asymmetrical Scrolled Back with Bolster' },
      { label: 'Shown Colour Options', value: 'Smoked Grey Velvet & Two-Tone Emerald / Grey Velvet' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_ACCENT,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-013',
    slug: 'sofas-pf-013',
    productCode: 'PF 013',
    name: 'Grey & Black Two-Tone Velvet Channel 3-Seater Sofa — PF 013',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Bold two-tone velvet 3-seater sofa combining a pearl-grey vertical channel-tufted backrest and deep bench seat with contrasting ribbed black velvet wrap-around armrests and plinth.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-017.jpg',
        alt: 'Priya Furniture PF 013 light-grey and black two-tone velvet channel-tufted 3-seater sofa front view',
        caption: 'PF 013 — Two-tone grey and black velvet 3-seater with vertical channel backrest.',
      },
      {
        url: '/assets/catalogue/sofas/pf-017-2.jpg',
        alt: 'Priya Furniture PF 013 light-grey and black two-tone velvet channel-tufted sofa side angle showing ribbed armrests',
        caption: 'PF 013 — Side profile highlighting ribbed black velvet exterior armrests.',
      },
    ],
    features: [
      'Striking two-tone light grey and jet-black velvet upholstery',
      'Vertical fluted inner backrest paired with ribbed outer arm detailing',
      'Deep plush seating engineered for contemporary living rooms and lounges',
      'Heavy-duty internal frame with balanced low-profile base',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater' },
      { label: 'Style', value: 'Two-Tone Contemporary · Channel & Ribbed Arm' },
      { label: 'Upholstery Shown', value: 'Light-Grey & Black Velvet' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-014',
    slug: 'sofas-pf-014',
    productCode: 'PF 014',
    name: 'Emerald Velvet Channel-Back 3-Seater Sofa with Contrast Piping — PF 014',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Rich emerald green velvet 3-seater sofa distinguished by a fluted vertical channel backrest, grid-tufted seat deck, sloped modern armrests, and tailored crimson-red contrast cord piping.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-018.jpg',
        alt: 'Priya Furniture PF 014 emerald green velvet 3-seater channel-back sofa with red contrast piping and tufted seat',
        caption: 'PF 014 — Emerald green velvet 3-seater accented with contrast piping and tufted seating.',
      },
    ],
    features: [
      'Vertical channel-tufted backrest with sculpted cushion crown',
      'Biscuit-tufted seat cushion for structured support',
      'Contrasting red cord piping accentuating sloped armrest seams',
      'Plush emerald velvet suited for boutique hospitality and feature lounges',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater' },
      { label: 'Style', value: 'Contemporary Velvet · Contrast Piped' },
      { label: 'Upholstery Shown', value: 'Emerald Green Velvet with Red Piping' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-015',
    slug: 'sofas-pf-015',
    productCode: 'PF 015',
    name: 'Pearl-Ivory Velvet Square-Arm 3-Seater Sofa on Gold Legs — PF 015',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Minimalist pearl-ivory velvet 3-seater sofa with tall structured back cushions, clean square track armrests, three deep seat cushions, and brushed gold tapered metal corner legs.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-019.jpg',
        alt: 'Priya Furniture PF 015 pearl-ivory velvet 3-seater modern square-arm sofa on gold tapered legs',
        caption: 'PF 015 — Pearl-ivory velvet 3-seater elevated on brushed gold metal legs.',
      },
    ],
    features: [
      'Three tall supportive back cushions with clean tailored seams',
      'Minimalist square track armrests for modern architectural interiors',
      'Brushed gold tapered metal legs offering sleek ground clearance',
      'Lustrous pearl-ivory velvet finish',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater' },
      { label: 'Style', value: 'Modern Minimalist · Gold Accent Legs' },
      { label: 'Upholstery Shown', value: 'Pearl-Ivory Velvet' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-016',
    slug: 'sofas-pf-016',
    productCode: 'PF 016',
    name: 'Heather Grey Woven Deep-Cushion 3-Seater Sofa — PF 016',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Relaxed modern 3-seater sofa upholstered in textured heather grey woven fabric with plush oversized seat and back cushions and wide tailored square armrests.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-020.jpg',
        alt: 'Priya Furniture PF 016 heather grey woven-fabric modern 3-seater deep-cushion square-arm sofa',
        caption: 'PF 016 — Heather grey textured woven 3-seater with deep lounge cushions.',
      },
    ],
    features: [
      'Deep-seated three-cushion comfort built for extended lounging',
      'Breathable textured heather grey woven upholstery fabric',
      'Wide square armrests with crisp welted seam profiles',
      'Versatile neutral design suited for residences and executive lounges',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater' },
      { label: 'Style', value: 'Modern Deep-Cushion · Square Arm' },
      { label: 'Upholstery Shown', value: 'Heather Grey Woven Fabric' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-017',
    slug: 'sofas-pf-017',
    productCode: 'PF 017',
    name: 'Solid-Wood X-Lattice Armrest 3-Seater Sofa — PF 017',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Handcrafted polished hardwood 3-seater sofa showcasing decorative X-lattice side frames, ribbed front leg columns, wide timber armrests, and removable teal-blue woven fabric cushions.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-021.jpg',
        alt: 'Priya Furniture PF 017 solid-wood X-lattice armrest 3-seater sofa with teal-blue fabric cushions',
        caption: 'PF 017 — Polished hardwood X-lattice frame sofa with teal upholstered cushions.',
      },
    ],
    features: [
      'Exposed solid hardwood frame with signature X-lattice side joinery',
      'Fluted decorative front timber legs with rich glossy wood polish',
      'Removable three-piece seat and backrest woven fabric cushions',
      'Ideal for homes, resorts, verandas, and traditional reception spaces',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater' },
      { label: 'Frame Material', value: 'Polished Solid Hardwood with X-Lattice Sides' },
      { label: 'Upholstery Shown', value: 'Teal-Blue Woven Fabric Cushions' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-018',
    slug: 'sofas-pf-018',
    productCode: 'PF 018',
    name: 'Black Leatherette Quilted 3-Seater Sofa with Walnut Wood Arms — PF 018',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Executive black leatherette 3-seater sofa pairing curved walnut-finish wooden armrests with a vertical-stitched upper headrest, crystal-button diamond-tufted lumbar band, and biscuit-quilted seat.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-022.jpg',
        alt: 'Priya Furniture PF 018 black leatherette 3-seater sofa with walnut-finish wooden armrests and crystal-button diamond-tufted back',
        caption: 'PF 018 — Black quilted leatherette 3-seater with polished walnut wooden armrests.',
      },
    ],
    features: [
      'Diamond-tufted lumbar panel embellished with sparkling crystal buttons',
      'Grid-quilted bench seat deck with cushioned upper headrest panels',
      'Contoured walnut-finish exposed wooden armrests with padded arm tops',
      'Durable wipe-clean black leatherette suited for offices and lounges',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater' },
      { label: 'Armrests', value: 'Walnut-Finish Contoured Wood with Cushioned Pads' },
      { label: 'Upholstery Shown', value: 'Black Quilted Leatherette with Crystal Buttons' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-019',
    slug: 'sofas-pf-019',
    productCode: 'PF 019',
    name: 'Forest Green Diamond-Tufted Sofa with Mahogany Wood Arms — PF 019',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Classic forest green leatherette 3-seater sofa featuring sculpted mahogany-finish curved wooden armrests, a full diamond button-tufted backrest, smooth bench seating, and buttoned lower front rail.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-023.jpg',
        alt: 'Priya Furniture PF 019 forest green leatherette 3-seater diamond-tufted sofa with curved mahogany-finish wooden armrests',
        caption: 'PF 019 — Forest green diamond-tufted leatherette 3-seater with mahogany wooden arms.',
      },
    ],
    features: [
      'Full diamond button-tufted backrest in heritage forest green leatherette',
      'Smoothly curved mahogany-polished hardwood armrests with padded tops',
      'Seamless supportive bench seat over a button-tufted lower apron',
      'Timeless design suited for executive offices, clubs, and living rooms',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater' },
      { label: 'Armrests', value: 'Curved Mahogany-Finish Hardwood' },
      { label: 'Upholstery Shown', value: 'Forest Green Leatherette' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-020',
    slug: 'sofas-pf-020',
    productCode: 'PF 020',
    name: 'Charcoal Velvet 3-Seater Sofa with Curved Wood Arms & Headrests — PF 020',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'High-comfort charcoal crushed-velvet 3-seater sofa featuring sculpted walnut-finish wooden armrests, ergonomic horizontal segmented backrests, and three cylindrical neck-support bolster headrests.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-024.jpg',
        alt: 'Priya Furniture PF 020 charcoal crushed-velvet 3-seater sofa with curved walnut wood armrests and three cylindrical headrests',
        caption: 'PF 020 — Charcoal velvet high-back 3-seater with sculpted wooden arms and neck bolsters.',
      },
    ],
    features: [
      'Three integrated cylindrical headrest bolsters for full neck support',
      'Ergonomic contoured backrest and lumbar cushioning',
      'Curved walnut-finish hardwood armrest trims',
      'Plush charcoal crushed-velvet upholstery',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater' },
      { label: 'Headrests', value: '3 Cylindrical Bolster Headrests' },
      { label: 'Upholstery Shown', value: 'Charcoal Velvet with Walnut Wood Arms' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-021',
    slug: 'sofas-pf-021',
    productCode: 'PF 021',
    name: 'Terracotta Rust Box-Arm 3-Seater Fabric Sofa — PF 021',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Contemporary terracotta-rust 3-seater fabric sofa designed with sturdy square box armrests, three contoured seat cushions, and a clean full-width supportive backrest.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-026.jpg',
        alt: 'Priya Furniture PF 021 terracotta rust-brown modern box-arm 3-seater fabric sofa',
        caption: 'PF 021 — Terracotta woven fabric 3-seater with modern square box arms.',
      },
    ],
    features: [
      'Three supportive individual seat cushions in rich terracotta fabric',
      'Structured wide box armrests for comfortable lounging',
      'Clean contemporary silhouette suited for home or commercial waiting spaces',
      'Solid timber base frame with discreet low legs',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater' },
      { label: 'Style', value: 'Modern Box-Arm · Everyday Lounge' },
      { label: 'Upholstery Shown', value: 'Terracotta / Rust-Brown Textured Fabric' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-022',
    slug: 'sofas-pf-022',
    productCode: 'PF 022',
    name: 'Terracotta Suede Crystal-Button 3-Seater Box-Arm Sofa — PF 022',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Soft terracotta-rust suede-velvet 3-seater box-arm sofa accented with twin crystal-button tufts on each segmented backrest cushion and three wide, deep seat pads.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-027.jpg',
        alt: 'Priya Furniture PF 022 terracotta suede-velvet 3-seater box-arm sofa with crystal-button back cushions',
        caption: 'PF 022 — Terracotta suede-velvet 3-seater with crystal-button tufted back cushions.',
      },
    ],
    features: [
      'Three segmented backrest cushions accented with twin crystal buttons each',
      'Plush suede-velvet upholstery with soft brushed texture',
      'Wide square armrests and generously proportioned seat depth',
      'High-density foam cushioning built to retain shape',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater' },
      { label: 'Style', value: 'Modern Box-Arm · Crystal Button Back' },
      { label: 'Upholstery Shown', value: 'Terracotta Suede-Velvet' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-023',
    slug: 'sofas-pf-023',
    productCode: 'PF 023',
    name: 'Red & White Contrast-Striped 3-Seater Lounge Sofa — PF 023',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Dynamic red and white two-tone 3-seater lounge sofa with swept contrasting white arms accented by racing-red stripes, dual horizontal backrest cushions, and matching vertical stripes.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-031.jpg',
        alt: 'Priya Furniture PF 023 red and white contrast-striped 3-seater fabric lounge sofa',
        caption: 'PF 023 — High-contrast red and white striped 3-seater commercial lounge sofa.',
      },
    ],
    features: [
      'Bold two-tone red and white striped upholstery for brand-forward lounges',
      'Sloped sculpted armrests with contrasting center stripe detailing',
      'Two-tier padded lumbar and upper backrest support',
      'Three individual plush seat cushions over a contrasting white plinth',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater' },
      { label: 'Style', value: 'Contemporary Two-Tone · Striped Accent' },
      { label: 'Upholstery Shown', value: 'Crimson Red & White Fabric' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-024',
    slug: 'sofas-pf-024',
    productCode: 'PF 024',
    name: 'Chocolate Brown Plush 3+1+1 (5-Seater) Pillow-Arm Sofa Set — PF 024',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Complete 5-seater (3+1+1) family and hospitality lounge set upholstered in deep chocolate brown fabric, featuring overstuffed pillow armrests, sculpted high-back cushioning, and lumbar bolsters.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-032.jpg',
        alt: 'Priya Furniture PF 024 chocolate brown plush 3+1+1 5-seater pillow-arm sofa set',
        caption: 'PF 024 — Plush 5-seater (3+1+1) pillow-arm sofa set in chocolate brown.',
      },
    ],
    features: [
      'Complete 5-seater ensemble comprising one 3-seater and two matching armchairs',
      'Generously padded pillow-top armrests for sink-in comfort',
      'High-back ergonomic two-tier cushioning for full shoulder and lumbar support',
      'Built on seasoned hardwood frames for multi-year family or lounge service',
    ],
    specifications: [
      { label: 'Configuration', value: '3+1+1 Sofa Set (5-Seater)' },
      { label: 'Style', value: 'Plush Pillow-Arm · High Back' },
      { label: 'Upholstery Shown', value: 'Chocolate Brown Soft Fabric' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_SET,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-025',
    slug: 'sofas-pf-025',
    productCode: 'PF 025',
    name: 'Turquoise & Black Leatherette 3+1+1 (5-Seater) Sofa Set — PF 025',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Coordinated 5-seater (3+1+1) commercial lounge sofa set in striking turquoise and black two-tone leatherette with signature curved backs, crystal button tufting, and contrasting curved arm trims.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-033.jpg',
        alt: 'Priya Furniture PF 025 turquoise and black leatherette 3+1+1 5-seater curved-back sofa set with crystal buttons',
        caption: 'PF 025 — Coordinated 3+1+1 turquoise and black leatherette sofa set.',
      },
    ],
    features: [
      'Complete 5-seater set (one 3-seater + two 1-seater armchairs)',
      'Signature curved upper backrest finished with crystal button accents',
      'Contrasting studded curved side panels on armrests',
      'Wipe-clean commercial-grade two-tone leatherette',
    ],
    specifications: [
      { label: 'Configuration', value: '3+1+1 Sofa Set (5-Seater)' },
      { label: 'Style', value: 'Two-Tone Curved-Back Commercial Lounge' },
      { label: 'Upholstery Shown', value: 'Turquoise & Black Leatherette' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_SET,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-026',
    slug: 'sofas-pf-026',
    productCode: 'PF 026',
    name: 'Taupe Suede 3+1 Sofa Set with Black Vertical Accents — PF 026',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Modern taupe-mocha suede 3+1 sofa set highlighted by twin jet-black vertical contrast stripes running across the seat and backrest, paired with curved padded armrests.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-034.jpg',
        alt: 'Priya Furniture PF 026 taupe mocha suede 3+1 sofa set with twin black vertical stripe accents',
        caption: 'PF 026 — Taupe suede 3+1 set with crisp black vertical stripe detailing.',
      },
    ],
    features: [
      'Coordinated 3-seater sofa and matching 1-seater armchair',
      'Twin vertical black contrast accent stripes for a tailored modern look',
      'Soft mocha-taupe suede fabric with padded sloped armrests',
      'Expandable to 3+1+1 or 3+2 sets on quotation',
    ],
    specifications: [
      { label: 'Configuration', value: '3+1 Sofa Set (4-Seater)' },
      { label: 'Style', value: 'Contemporary Contrast-Striped Lounge' },
      { label: 'Upholstery Shown', value: 'Taupe / Mocha Suede with Black Stripes' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_SET,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-027',
    slug: 'sofas-pf-027',
    productCode: 'PF 027',
    name: 'Ivory Bouclé Petal-Tufted Round Accent Chair & Ottoman — PF 027',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Sculptural ivory bouclé round accent lounge chair crafted with overlapping plush petal-tufted channel contours and a matching fluted circular ottoman pouf.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-035.jpg',
        alt: 'Priya Furniture PF 027 ivory bouclé petal-tufted round accent lounge chair with matching ottoman pouf',
        caption: 'PF 027 — Sculpted ivory bouclé petal-tufted lounge chair paired with round ottoman.',
      },
    ],
    features: [
      'Statement petal-tufted wrap-around curved barrel backrest',
      'Includes matching channel-pleated round ottoman footrest',
      'Tactile luxury ivory bouclé upholstery for boutique lobbies and bedrooms',
      'Generously cushioned circular seat for cocooning comfort',
    ],
    specifications: [
      { label: 'Configuration', value: '1-Seater Accent Lounge Chair + Round Ottoman' },
      { label: 'Style', value: 'Designer Sculptural · Petal-Tufted' },
      { label: 'Upholstery Shown', value: 'Ivory Textured Bouclé Fabric' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_ACCENT,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-028',
    slug: 'sofas-pf-028',
    productCode: 'PF 028',
    name: 'Black Leatherette Plush High-Back Single Lounge Chair — PF 028',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Deep-cushioned black leatherette high-back single-seater lounge chair with overstuffed rounded pillow arms, multi-channel cushioned headrest and lumbar support, and boxed base.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-036.jpg',
        alt: 'Priya Furniture PF 028 black leatherette plush high-back single-seater lounge chair',
        caption: 'PF 028 — Plush high-back single-seater executive lounge chair (available singly or in pairs).',
      },
    ],
    features: [
      'Tall multi-tier cushioned backrest with built-in head and lumbar bolster',
      'Generously overstuffed rounded pillow armrests',
      'Deep supportive seat engineered for home theatres, cabins, and lounges',
      'Easy-clean supple black leatherette finish',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '1-Seater Single Lounge Chair (Pair Available)' },
      { label: 'Style', value: 'Plush High-Back · Executive / Home Theatre' },
      { label: 'Upholstery Shown', value: 'Black Leatherette' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_ACCENT,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-029',
    slug: 'sofas-pf-029',
    productCode: 'PF 029',
    name: 'Teal Velvet Sculpted-Back Rounded Chaise Lounge Diwan — PF 029',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Elegant teal textured-velvet open-end rounded chaise lounge diwan designed with a gracefully sweeping asymmetrical backrest, full-length cushioned deck, and two matching throw cushions.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-037.jpg',
        alt: 'Priya Furniture PF 029 teal textured-velvet sculpted-back rounded chaise lounge diwan sofa with two cushions',
        caption: 'PF 029 — Teal textured-velvet open-end rounded chaise lounge / diwan.',
      },
    ],
    features: [
      'Open-end rounded chaise deck paired with sweeping sculpted backrest',
      'Generously padded full-length lounging surface with corded edge piping',
      'Includes two coordinated decorative square cushions',
      'Ideal accent piece for master bedrooms, reception foyers, and boutique suites',
    ],
    specifications: [
      { label: 'Type', value: 'Open-End Rounded Chaise Lounge / Diwan' },
      { label: 'Style', value: 'Asymmetrical Sculpted Back' },
      { label: 'Upholstery Shown', value: 'Teal Textured Velvet' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_ACCENT,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-030',
    slug: 'sofas-pf-030',
    productCode: 'PF 030',
    name: 'Warm Taupe Suede Plush High-Back 3-Seater Lounge Sofa — PF 030',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Luxuriously cushioned warm taupe suede 3-seater lounge sofa built with tall split-back cushions, gold-tone accent detailing along the headrest seams, and thick pillowed armrests.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-040.jpg',
        alt: 'Priya Furniture PF 030 warm taupe suede 3-seater plush high-back lounge sofa with gold headrest accents',
        caption: 'PF 030 — Plush warm taupe suede high-back 3-seater with subtle gold trim accents.',
      },
    ],
    features: [
      'Ergonomic tall high-back cushioning with upper neck-support crowns',
      'Subtle metallic gold accent piping along upper backrest seams',
      'Plush padded armrests and deep sink-in three-seat deck',
      'Soft brushed warm taupe suede fabric',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater' },
      { label: 'Style', value: 'Plush High-Back · Luxury Lounge' },
      { label: 'Upholstery Shown', value: 'Warm Taupe Suede Fabric' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-031',
    slug: 'sofas-pf-031',
    productCode: 'PF 031',
    name: 'Turquoise & Patterned-Grey Scroll-Arm 3-Seater Sofa — PF 031',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Two-tone 3-seater fabric sofa uniting vivid turquoise seating and backrest cushions with a patterned-grey base and sweeping scroll armrests.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-044.jpg',
        alt: 'Priya Furniture PF 031 turquoise and patterned-grey two-tone fabric 3-seater scroll-arm sofa',
        caption: 'PF 031 — Two-tone turquoise and patterned-grey scroll-arm 3-seater sofa.',
      },
    ],
    features: [
      'Distinctive two-tone upholstery combining solid turquoise with patterned grey',
      'Sweeping curved scroll armrests with soft foam wrapping',
      'Comfortable three-seater bench deck with supportive backrest',
      'Custom fabric pairings available across dozens of shades',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater' },
      { label: 'Style', value: 'Two-Tone Scroll-Arm Lounge' },
      { label: 'Upholstery Shown', value: 'Turquoise & Patterned-Grey Fabric' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
  {
    id: 'sofas-pf-032',
    slug: 'sofas-pf-032',
    productCode: 'PF 032',
    name: 'Royal Blue & Black Striped-Back 3-Seater Sofa — PF 032',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    description:
      'Distinctive royal blue and black two-tone 3-seater sofa featuring contrasting vertical backrest stripe inlays, curved padded arms, and geometric diamond base accents along the lower apron.',
    images: [
      {
        url: '/assets/catalogue/sofas/pf-048.jpg',
        alt: 'Priya Furniture PF 032 royal blue and black two-tone 3-seater sofa with vertical backrest stripes and diamond base accents',
        caption: 'PF 032 — Royal blue and black 3-seater with vertical stripe inlays and diamond base motifs.',
      },
    ],
    features: [
      'Tailored vertical contrast stripes across the backrest',
      'Decorative diamond inlays along the lower front apron',
      'Soft padded two-tone armrests and supportive seat deck',
      'Sturdy commercial-grade hardwood construction',
    ],
    specifications: [
      { label: 'Seating Capacity', value: '3-Seater' },
      { label: 'Style', value: 'Two-Tone Striped-Back Lounge' },
      { label: 'Upholstery Shown', value: 'Royal Blue & Black Fabric' },
    ],
    customisationOptions: SOFA_CUSTOMISATION_STANDARD,
    availabilityStatus: 'Available on Quotation',
    pricingLabel: 'Price on Quotation',
  },
];
