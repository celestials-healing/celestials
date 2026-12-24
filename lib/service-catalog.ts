export type ServiceDomain = 'reiki' | 'astrology';

export interface CatalogServiceInput {
  id: string;
  name: string;
  description: string;
  price: number;
  displayPrice: string;
  duration: string;
  level: string;
  features: readonly string[];
}

export interface CatalogCategoryDefinition {
  title: string;
  services: readonly CatalogServiceInput[];
}

export interface CatalogService extends CatalogServiceInput {
  domain: ServiceDomain;
  categoryKey: string;
  categoryTitle: string;
}

export class ServiceCatalogError extends Error {
  readonly code: 'INVALID_SERVICE_ID' | 'SERVICE_NOT_FOUND';
  readonly status: 400 | 404;

  constructor(
    code: 'INVALID_SERVICE_ID' | 'SERVICE_NOT_FOUND',
    message: string,
    status: 400 | 404
  ) {
    super(message);
    this.name = 'ServiceCatalogError';
    this.code = code;
    this.status = status;
  }
}

export const REIKI_SERVICE_CATALOG: Record<string, CatalogCategoryDefinition> = {
  training: {
    title: 'Reiki Training & Certification',
    services: [
      {
        id: 'reiki-training-reiki-level-1-2',
        name: 'Reiki Level 1 & 2',
        description: 'Self-healing, energy basics, hand positions, distant healing, Reiki symbols, professional practice',
        price: 44000,
        displayPrice: '₹44,000',
        duration: 'Per Certification',
        level: 'Foundation',
        features: ['Self-healing techniques', 'Energy basics', 'Hand positions', 'Distant healing', 'Reiki symbols', 'Professional practice'],
      },
      {
        id: 'reiki-training-reiki-master-practitioner',
        name: 'Reiki Master Practitioner',
        description: 'Advanced techniques & higher energy frequencies',
        price: 55000,
        displayPrice: '₹55,000',
        duration: 'Per Certification',
        level: 'Advanced',
        features: ['Advanced techniques', 'Higher frequencies', 'Master level symbols', 'Enhanced healing abilities', 'Professional mastery'],
      },
      {
        id: 'reiki-training-reiki-master-teacher-shinpiden',
        name: 'Reiki Master Teacher (Shinpiden)',
        description: 'Teacher training & attunement skills',
        price: 77000,
        displayPrice: '₹77,000',
        duration: 'Per Certification',
        level: 'Teacher',
        features: ['Teacher training', 'Attunement skills', 'Student guidance', 'Sacred teachings', 'Lineage connection'],
      },
      {
        id: 'reiki-training-fusion-reiki-training',
        name: 'Fusion Reiki® Training',
        description: 'Compassion-focused higher vibration healing',
        price: 55000,
        displayPrice: '₹55,000',
        duration: 'Per Certification',
        level: 'Specialized',
        features: ['Compassion-focused', 'Higher vibrations', 'Advanced healing', 'Fusion techniques', 'Heart-centered practice'],
      },
      {
        id: 'reiki-training-crystal-reiki',
        name: 'Crystal Reiki',
        description: 'Combining Reiki with crystal energy work',
        price: 44000,
        displayPrice: '₹44,000',
        duration: 'Per Certification',
        level: 'Crystal',
        features: ['Crystal integration', 'Energy amplification', 'Stone selection', 'Grid techniques', 'Crystal healing'],
      },
      {
        id: 'reiki-training-animal-reiki-certification',
        name: 'Animal Reiki Certification',
        description: 'Healing for pets and animals',
        price: 55000,
        displayPrice: '₹55,000',
        duration: 'Per Certification',
        level: 'Animal',
        features: ['Animal communication', 'Pet healing', 'Wildlife techniques', 'Gentle approach', 'Animal ethics'],
      },
      {
        id: 'reiki-training-childrens-reiki-classes',
        name: "Children's Reiki Classes",
        description: 'Gentle, age-appropriate techniques',
        price: 33000,
        displayPrice: '₹33,000',
        duration: 'Per Certification',
        level: 'Youth',
        features: ['Age-appropriate', 'Gentle techniques', 'Fun approach', 'Safety focus', 'Child-friendly methods'],
      },
    ],
  },
  healing: {
    title: 'Reiki Healing Services',
    services: [
      {
        id: 'reiki-healing-distance-healing-package',
        name: 'Distance Healing Package',
        description: '14 Sessions of Reiki Healing for 7 Days - complete healing bundle',
        price: 14000,
        displayPrice: '₹14,000',
        duration: '7-Day Package',
        level: 'Intensive',
        features: ['14 healing sessions', '7-day intensive', 'Distance healing', 'Complete bundle', 'Stress relief', 'Anxiety support'],
      },
      {
        id: 'reiki-healing-in-person-reiki-healing',
        name: 'In-Person Reiki Healing',
        description: 'For stress, anxiety, physical ailments - 1 hour healing session',
        price: 9000,
        displayPrice: '₹9,000',
        duration: '1 Hour Session',
        level: 'Personal',
        features: ['In-person healing', '1 hour session', 'Stress relief', 'Anxiety support', 'Physical healing', 'Personal attention'],
      },
      {
        id: 'reiki-healing-distance-reiki-healing',
        name: 'Distance Reiki Healing',
        description: 'Via Zoom, phone, or Reiki grid',
        price: 4000,
        displayPrice: '₹4,000',
        duration: 'Per Session',
        level: 'Remote',
        features: ['Remote healing', 'Zoom sessions', 'Phone healing', 'Reiki grid', 'Convenient access'],
      },
      {
        id: 'reiki-healing-chakra-balancing-with-reiki',
        name: 'Chakra Balancing with Reiki',
        description: 'Using crystals, sound, and Reiki energy',
        price: 8000,
        displayPrice: '₹8,000',
        duration: 'Per Session',
        level: 'Balancing',
        features: ['Chakra alignment', 'Crystal integration', 'Sound healing', 'Energy balancing', 'Holistic approach'],
      },
      {
        id: 'reiki-healing-emotional-healing-reiki',
        name: 'Emotional Healing Reiki',
        description: 'Trauma release, emotional balancing - 7-day intensive',
        price: 14000,
        displayPrice: '₹14,000',
        duration: '7-Day Package',
        level: 'Emotional',
        features: ['14 healing sessions', 'Trauma release', 'Emotional balance', 'Deep healing', 'Recovery support'],
      },
      {
        id: 'reiki-healing-reiki-for-pain-management',
        name: 'Reiki for Pain Management',
        description: 'Chronic pain, injury recovery',
        price: 4000,
        displayPrice: '₹4,000',
        duration: 'Per Session',
        level: 'Physical',
        features: ['Pain relief', 'Chronic conditions', 'Injury recovery', 'Natural healing', 'Comfort enhancement'],
      },
      {
        id: 'reiki-healing-pre-post-surgery-reiki',
        name: 'Pre & Post Surgery Reiki',
        description: 'For faster healing and reduced anxiety - 7-day support',
        price: 14000,
        displayPrice: '₹14,000',
        duration: '7-Day Package',
        level: 'Medical',
        features: ['14 healing sessions', 'Surgery support', 'Faster healing', 'Anxiety reduction', 'Recovery enhancement'],
      },
      {
        id: 'reiki-healing-pregnancy-fertility-reiki',
        name: 'Pregnancy & Fertility Reiki',
        description: 'For conception support and prenatal wellness - 7-day care',
        price: 14000,
        displayPrice: '₹14,000',
        duration: '7-Day Package',
        level: 'Maternal',
        features: ['14 healing sessions', 'Fertility support', 'Prenatal wellness', 'Conception aid', 'Maternal care'],
      },
      {
        id: 'reiki-healing-sleep-relaxation-reiki',
        name: 'Sleep & Relaxation Reiki',
        description: 'Deep relaxation sessions',
        price: 4000,
        displayPrice: '₹4,000',
        duration: 'Per Session',
        level: 'Wellness',
        features: ['Deep relaxation', 'Sleep improvement', 'Stress reduction', 'Peace enhancement', 'Rest quality'],
      },
      {
        id: 'reiki-healing-space-clearing-reiki',
        name: 'Space Clearing Reiki',
        description: 'Clearing negative energy from homes/offices - 1 hour visit',
        price: 9000,
        displayPrice: '₹9,000',
        duration: '1 Hour Visit',
        level: 'Environmental',
        features: ['Space clearing', 'Negative energy removal', 'Home harmony', 'Office wellness', 'Environmental healing'],
      },
    ],
  },
  holistic: {
    title: 'Holistic & Integrative Services',
    services: [
      {
        id: 'reiki-holistic-crystal-healing-therapy',
        name: 'Crystal Healing Therapy',
        description: 'Gemstone layouts with Reiki',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Custom',
        level: 'Crystal',
        features: ['Gemstone layouts', 'Crystal selection', 'Energy amplification', 'Healing grids', 'Stone therapy'],
      },
      {
        id: 'reiki-holistic-sound-healing-with-reiki',
        name: 'Sound Healing with Reiki',
        description: 'Tibetan bowls, gongs, tuning forks',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Custom',
        level: 'Sound',
        features: ['Tibetan bowls', 'Gong therapy', 'Tuning forks', 'Vibrational healing', 'Sound frequencies'],
      },
      {
        id: 'reiki-holistic-guided-meditation-reiki',
        name: 'Guided Meditation & Reiki',
        description: 'Mindfulness with energy work',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Custom',
        level: 'Meditation',
        features: ['Guided meditation', 'Mindfulness practice', 'Energy integration', 'Mental clarity', 'Spiritual connection'],
      },
      {
        id: 'reiki-holistic-breathwork-reiki-fusion',
        name: 'Breathwork & Reiki Fusion',
        description: 'Pranayama or breath therapy with Reiki',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Custom',
        level: 'Breathwork',
        features: ['Pranayama techniques', 'Breath therapy', 'Energy activation', 'Life force enhancement', 'Breathing mastery'],
      },
      {
        id: 'reiki-holistic-aura-cleansing-energy-scanning',
        name: 'Aura Cleansing & Energy Scanning',
        description: 'Before and after healing sessions',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Custom',
        level: 'Aura',
        features: ['Aura reading', 'Energy scanning', 'Field cleansing', 'Blockage detection', 'Energetic assessment'],
      },
      {
        id: 'reiki-holistic-pendulum-dowsing-with-reiki',
        name: 'Pendulum Dowsing with Reiki',
        description: 'Energy block detection and clearing',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Custom',
        level: 'Dowsing',
        features: ['Pendulum work', 'Block detection', 'Energy mapping', 'Clearing techniques', 'Divination skills'],
      },
      {
        id: 'reiki-holistic-reiki-yoga-integration',
        name: 'Reiki & Yoga Integration',
        description: 'Gentle asanas with energy channeling',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Custom',
        level: 'Yoga',
        features: ['Yoga integration', 'Gentle asanas', 'Energy flow', 'Movement healing', 'Mind-body unity'],
      },
    ],
  },
  specialized: {
    title: 'Specialized Reiki Programs',
    services: [
      {
        id: 'reiki-specialized-corporate-wellness-reiki',
        name: 'Corporate Wellness Reiki',
        description: 'Stress relief for teams',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Corporate',
        level: 'Business',
        features: ['Team healing', 'Workplace wellness', 'Stress management', 'Productivity enhancement', 'Group sessions'],
      },
      {
        id: 'reiki-specialized-wellness-retreat-packages',
        name: 'Wellness Retreat Packages',
        description: 'Weekend or 7-day immersive retreats',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Retreat',
        level: 'Immersive',
        features: ['Retreat setting', 'Immersive healing', 'Group energy', 'Nature connection', 'Deep transformation'],
      },
      {
        id: 'reiki-specialized-reiki-for-children-teen-wellness',
        name: 'Reiki for Children & Teen Wellness',
        description: 'Focus, emotional stability',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Youth',
        level: 'Developmental',
        features: ['Youth focus', 'Emotional stability', 'Concentration aid', 'Behavioral support', 'Growth enhancement'],
      },
      {
        id: 'reiki-specialized-reiki-for-elderly-care',
        name: 'Reiki for Elderly Care',
        description: 'Mobility, comfort, and emotional peace',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Elder Care',
        level: 'Senior',
        features: ['Mobility support', 'Comfort enhancement', 'Emotional peace', 'Gentle healing', 'Senior care'],
      },
      {
        id: 'reiki-specialized-reiki-for-athletes',
        name: 'Reiki for Athletes',
        description: 'Recovery, focus, performance',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Athletic',
        level: 'Performance',
        features: ['Recovery acceleration', 'Focus enhancement', 'Performance boost', 'Injury prevention', 'Athletic wellness'],
      },
      {
        id: 'reiki-specialized-reiki-for-addiction-recovery',
        name: 'Reiki for Addiction Recovery',
        description: 'Emotional and energetic support',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Recovery',
        level: 'Support',
        features: ['Recovery support', 'Emotional healing', 'Energetic balance', 'Addiction aid', 'Holistic recovery'],
      },
      {
        id: 'reiki-specialized-reiki-for-grief-healing',
        name: 'Reiki for Grief Healing',
        description: 'Emotional resilience after loss',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Grief Support',
        level: 'Emotional',
        features: ['Grief processing', 'Emotional resilience', 'Loss support', 'Healing comfort', 'Peace restoration'],
      },
    ],
  },
  digital: {
    title: 'Digital & Global Services',
    services: [
      {
        id: 'reiki-digital-online-reiki-attunements',
        name: 'Online Reiki Attunements',
        description: 'Live or pre-recorded certifications',
        price: 0,
        displayPrice: 'Coming Soon',
        duration: 'Online',
        level: 'Digital',
        features: ['Online attunements', 'Live sessions', 'Recorded options', 'Global access', 'Digital certification'],
      },
      {
        id: 'reiki-digital-membership-healing-circles',
        name: 'Membership Healing Circles',
        description: 'Monthly group healing over Zoom',
        price: 0,
        displayPrice: 'Coming Soon',
        duration: 'Monthly',
        level: 'Community',
        features: ['Group healing', 'Monthly sessions', 'Community support', 'Zoom meetings', 'Collective energy'],
      },
      {
        id: 'reiki-digital-reiki-healing-subscription',
        name: 'Reiki Healing Subscription',
        description: 'Weekly distant Reiki sessions',
        price: 0,
        displayPrice: 'Coming Soon',
        duration: 'Weekly',
        level: 'Subscription',
        features: ['Weekly healing', 'Subscription model', 'Consistent support', 'Remote sessions', 'Ongoing wellness'],
      },
      {
        id: 'reiki-digital-recorded-guided-meditations',
        name: 'Recorded Guided Meditations',
        description: 'Downloadable content',
        price: 0,
        displayPrice: 'Coming Soon',
        duration: 'Download',
        level: 'Content',
        features: ['Guided meditations', 'Downloadable', 'Self-paced', 'Audio content', 'Personal practice'],
      },
      {
        id: 'reiki-digital-e-learning-reiki-courses',
        name: 'E-learning Reiki Courses',
        description: 'Videos, workbooks, quizzes',
        price: 0,
        displayPrice: 'Coming Soon',
        duration: 'Self-Paced',
        level: 'Education',
        features: ['Video lessons', 'Workbooks', 'Interactive quizzes', 'Self-paced learning', 'Comprehensive curriculum'],
      },
      {
        id: 'reiki-digital-global-energy-exchange-groups',
        name: 'Global Energy Exchange Groups',
        description: 'Online community circles',
        price: 0,
        displayPrice: 'Coming Soon',
        duration: 'Community',
        level: 'Global',
        features: ['Global community', 'Energy exchange', 'Online circles', 'Peer support', 'Worldwide connection'],
      },
      {
        id: 'reiki-digital-personalized-energy-reports',
        name: 'Personalized Energy Reports',
        description: 'Feedback on energy patterns after sessions',
        price: 0,
        displayPrice: 'Coming Soon',
        duration: 'Custom',
        level: 'Analysis',
        features: ['Energy analysis', 'Personal feedback', 'Pattern recognition', 'Progress tracking', 'Detailed reports'],
      },
    ],
  },
};

export const ASTROLOGY_SERVICE_CATALOG: Record<string, CatalogCategoryDefinition> = {
  core: {
    title: 'Core Astrology Services',
    services: [
      {
        id: 'astrology-core-vedic-astrology-consultations',
        name: 'Vedic Astrology Consultations',
        description: 'Birth Chart, Lagna, Moon Chart, D9, Transit Analysis',
        price: 21000,
        displayPrice: '₹21,000',
        duration: '1 Hr Consultation',
        level: 'Comprehensive',
        features: ['10 Questions covered', '10 days followup validity', 'Birth chart analysis', 'Transit predictions', 'Remedial suggestions'],
      },
      {
        id: 'astrology-core-western-astrology-readings',
        name: 'Western Astrology Readings',
        description: 'Natal chart, Solar Return, Progressions',
        price: 21000,
        displayPrice: '₹21,000',
        duration: '1 Hr Consultation',
        level: 'Comprehensive',
        features: ['10 Questions covered', '10 days followup validity', 'Natal chart reading', 'Solar return analysis', 'Progressive forecasts'],
      },
      {
        id: 'astrology-core-horoscope-preparation',
        name: 'Horoscope Preparation',
        description: 'North Indian, South Indian, Western style charts',
        price: 51000,
        displayPrice: '₹51,000',
        duration: 'Per Horoscope',
        level: 'Detailed',
        features: ['Multiple chart styles', 'Comprehensive analysis', 'Detailed predictions', 'Professional format'],
      },
      {
        id: 'astrology-core-marriage-compatibility-matching',
        name: 'Marriage & Compatibility Matching',
        description: 'Kundali Milan, Synastry, Composite Charts',
        price: 31000,
        displayPrice: '₹31,000',
        duration: '1 Hr Consultation',
        level: 'Relationship',
        features: ['5 Questions covered', '10 days followup validity', 'Compatibility analysis', 'Marriage timing', 'Relationship guidance'],
      },
      {
        id: 'astrology-core-career-business-guidance',
        name: 'Career & Business Guidance',
        description: 'D10 Chart, Transit Analysis for professional growth',
        price: 31000,
        displayPrice: '₹31,000',
        duration: '1 Hr Consultation',
        level: 'Professional',
        features: ['5 Questions covered', '10 days followup validity', 'Career timing', 'Business prospects', 'Success periods'],
      },
      {
        id: 'astrology-core-wealth-financial-astrology',
        name: 'Wealth & Financial Astrology',
        description: 'Dhana Yoga, Planetary Periods for financial growth',
        price: 31000,
        displayPrice: '₹31,000',
        duration: '1 Hr Consultation',
        level: 'Financial',
        features: ['5 Questions covered', '10 days followup validity', 'Wealth periods', 'Investment timing', 'Financial remedies'],
      },
      {
        id: 'astrology-core-health-medical-astrology',
        name: 'Health & Medical Astrology',
        description: 'Prevention-oriented health guidance (not diagnosis)',
        price: 31000,
        displayPrice: '₹31,000',
        duration: '1 Hr Consultation',
        level: 'Wellness',
        features: ['5 Questions covered', '10 days followup validity', 'Health periods', 'Preventive guidance', 'Wellness timing'],
      },
      {
        id: 'astrology-core-child-horoscope',
        name: 'Child Horoscope',
        description: 'Future Potential, Education, Career Guidance for children',
        price: 21000,
        displayPrice: '₹21,000',
        duration: '1 Hr Consultation',
        level: 'Family',
        features: ['10 Questions covered', '10 days followup validity', 'Educational guidance', 'Career potential', 'Talent identification'],
      },
    ],
  },
  specialized: {
    title: 'Specialized Astrology Services',
    services: [
      {
        id: 'astrology-specialized-muhurta-auspicious-timing',
        name: 'Muhurta (Auspicious Timing)',
        description: 'For marriage, business launches, travel, important events',
        price: 11000,
        displayPrice: '₹11,000',
        duration: '15 Minutes',
        level: 'Timing',
        features: ['Per muhurta consultation', 'Best timing selection', 'Event optimization', 'Auspicious periods'],
      },
      {
        id: 'astrology-specialized-prashna-horary-astrology',
        name: 'Prashna (Horary Astrology)',
        description: 'Question-based predictions for specific queries',
        price: 21000,
        displayPrice: '₹21,000',
        duration: 'Per Session',
        level: 'Specific',
        features: ['2 Questions covered', 'Immediate answers', 'Precise predictions', 'Quick insights'],
      },
      {
        id: 'astrology-specialized-electional-astrology',
        name: 'Electional Astrology',
        description: 'Choosing the right date/time for important events',
        price: 110000,
        displayPrice: '₹1,10,000',
        duration: 'Comprehensive',
        level: 'Premium',
        features: ['5 Events covered', 'Related influences', 'Optimal timing', 'Success maximization'],
      },
      {
        id: 'astrology-specialized-relocation-astrology',
        name: 'Relocation Astrology',
        description: 'Identifying best cities/countries for success',
        price: 21000,
        displayPrice: '₹21,000',
        duration: 'Per Session',
        level: 'Location',
        features: ['2 Questions covered', 'Location analysis', 'Success factors', 'Relocation timing'],
      },
      {
        id: 'astrology-specialized-astrocartography',
        name: 'Astrocartography',
        description: 'Mapping planetary influence across the globe',
        price: 110000,
        displayPrice: '₹1,10,000',
        duration: 'Comprehensive',
        level: 'Global',
        features: ['World-wide mapping', 'Planetary influences', 'Best locations', 'Travel guidance'],
      },
      {
        id: 'astrology-specialized-past-life-karmic-astrology',
        name: 'Past Life & Karmic Astrology',
        description: 'Spiritual insights based on nodes & Dasha periods',
        price: 31000,
        displayPrice: '₹31,000',
        duration: 'Per Session',
        level: 'Spiritual',
        features: ['Karmic patterns', 'Soul purpose', 'Past life influences', 'Spiritual growth'],
      },
      {
        id: 'astrology-specialized-relationship-love-astrology',
        name: 'Relationship & Love Astrology',
        description: 'Including global dating compatibility analysis',
        price: 51000,
        displayPrice: '₹51,000',
        duration: 'Per Session',
        level: 'Romance',
        features: ['Love compatibility', 'Relationship timing', 'Dating guidance', 'Partnership insights'],
      },
      {
        id: 'astrology-specialized-wealth-expansion-consultations',
        name: 'Wealth Expansion Consultations',
        description: 'Investment timing, business cycles analysis',
        price: 110000,
        displayPrice: '₹1,10,000',
        duration: 'Premium',
        level: 'Investment',
        features: ['Investment timing', 'Business cycles', 'Wealth periods', 'Financial strategy'],
      },
      {
        id: 'astrology-specialized-corporate-astrology',
        name: 'Corporate Astrology',
        description: 'Business chart readings, mergers & expansion timing',
        price: 110000,
        displayPrice: '₹1,10,000',
        duration: 'Corporate',
        level: 'Business',
        features: ['Company analysis', 'Merger timing', 'Expansion periods', 'Corporate strategy'],
      },
      {
        id: 'astrology-specialized-gemstone-recommendation',
        name: 'Gemstone Recommendation',
        description: 'Based on planetary weaknesses and strengths',
        price: 51000,
        displayPrice: '₹51,000',
        duration: 'Per Session',
        level: 'Remedial',
        features: ['Planetary analysis', 'Gemstone selection', 'Wearing guidelines', 'Remedial benefits'],
      },
    ],
  },
  digital: {
    title: 'Modern Digital Services',
    services: [
      {
        id: 'astrology-digital-astrology-mobile-app-readings',
        name: 'Astrology Mobile App Readings',
        description: 'Instant reports via mobile application',
        price: 0,
        displayPrice: 'Coming Soon',
        duration: 'Instant',
        level: 'Digital',
        features: ['Instant reports', 'Mobile convenience', 'AI-powered insights', 'Real-time updates'],
      },
      {
        id: 'astrology-digital-ai-powered-personalized-reports',
        name: 'AI-Powered Personalized Reports',
        description: 'Automated but astrologer-approved predictions',
        price: 0,
        displayPrice: 'Coming Soon',
        duration: 'Automated',
        level: 'AI-Enhanced',
        features: ['AI automation', 'Astrologer approval', 'Personalized insights', 'Quick delivery'],
      },
      {
        id: 'astrology-digital-video-call-consultations',
        name: 'Video Call Consultations',
        description: 'Zoom consultations for global reach',
        price: 0,
        displayPrice: 'Coming Soon',
        duration: 'Global',
        level: 'Online',
        features: ['Global accessibility', 'Video interaction', 'Screen sharing', 'Recording option'],
      },
      {
        id: 'astrology-digital-recorded-predictions',
        name: 'Recorded Predictions',
        description: 'Audio/Video predictions sent via email or app',
        price: 0,
        displayPrice: 'Coming Soon',
        duration: 'Recorded',
        level: 'Flexible',
        features: ['Recorded format', 'Email delivery', 'Replay option', 'Personal archive'],
      },
      {
        id: 'astrology-digital-subscription-horoscope-service',
        name: 'Subscription Horoscope Service',
        description: 'Daily/weekly via app or WhatsApp',
        price: 0,
        displayPrice: 'Coming Soon',
        duration: 'Subscription',
        level: 'Regular',
        features: ['Daily updates', 'WhatsApp delivery', 'Subscription model', 'Regular insights'],
      },
      {
        id: 'astrology-digital-astrology-e-courses-webinars',
        name: 'Astrology e-Courses & Webinars',
        description: 'Learn Vedic, Western, Numerology, Tarot',
        price: 0,
        displayPrice: 'Coming Soon',
        duration: 'Educational',
        level: 'Learning',
        features: ['Multiple systems', 'Interactive learning', 'Expert instruction', 'Certification options'],
      },
    ],
  },
  spiritual: {
    title: 'Spiritual & Related Services',
    services: [
      {
        id: 'astrology-spiritual-numerology',
        name: 'Numerology',
        description: 'Name correction, lucky numbers analysis',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Custom',
        level: 'Numerical',
        features: ['Name analysis', 'Lucky numbers', 'Life path', 'Numerical remedies'],
      },
      {
        id: 'astrology-spiritual-tarot-oracle-card-readings',
        name: 'Tarot & Oracle Card Readings',
        description: 'Intuitive card readings for guidance',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Custom',
        level: 'Intuitive',
        features: ['Card readings', 'Intuitive insights', 'Future guidance', 'Spiritual clarity'],
      },
      {
        id: 'astrology-spiritual-palmistry-face-reading',
        name: 'Palmistry & Face Reading',
        description: 'Physical features analysis for personality insights',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Custom',
        level: 'Physical',
        features: ['Palm analysis', 'Facial features', 'Personality traits', 'Life indicators'],
      },
      {
        id: 'astrology-spiritual-reiki-healing-chakra-balancing',
        name: 'Reiki Healing & Chakra Balancing',
        description: 'Energy healing linked with planetary energies',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Custom',
        level: 'Energy',
        features: ['Energy healing', 'Chakra balance', 'Planetary alignment', 'Holistic wellness'],
      },
      {
        id: 'astrology-spiritual-mantra-remedy-suggestions',
        name: 'Mantra & Remedy Suggestions',
        description: 'Vedic mantras, planetary pacification techniques',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Custom',
        level: 'Remedial',
        features: ['Vedic mantras', 'Planetary remedies', 'Chanting guidance', 'Spiritual practices'],
      },
      {
        id: 'astrology-spiritual-yantra-talisman-preparation',
        name: 'Yantra & Talisman Preparation',
        description: 'Sacred geometry and protective talismans',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Custom',
        level: 'Sacred',
        features: ['Sacred geometry', 'Protective talismans', 'Energized yantras', 'Spiritual tools'],
      },
      {
        id: 'astrology-spiritual-vastu-shastra-consultations',
        name: 'Vastu Shastra Consultations',
        description: 'Home & office energy optimization',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Custom',
        level: 'Space',
        features: ['Space harmony', 'Energy flow', 'Directional guidance', 'Environmental balance'],
      },
      {
        id: 'astrology-spiritual-planetary-rituals-homas-poojas',
        name: 'Planetary Rituals (Homas & Poojas)',
        description: 'Online participation in sacred rituals',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Custom',
        level: 'Ritual',
        features: ['Sacred rituals', 'Online participation', 'Planetary pacification', 'Spiritual ceremonies'],
      },
    ],
  },
  premium: {
    title: 'Premium & Membership Services',
    services: [
      {
        id: 'astrology-premium-annual-membership-plans',
        name: 'Annual Membership Plans',
        description: 'Unlimited short consultations throughout the year',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Annual',
        level: 'Membership',
        features: ['Unlimited consultations', 'Priority booking', 'Exclusive benefits', 'Year-round support'],
      },
      {
        id: 'astrology-premium-couple-family-plans',
        name: 'Couple & Family Plans',
        description: 'Relationship & child guidance together',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Family',
        level: 'Group',
        features: ['Family analysis', 'Relationship harmony', 'Child guidance', 'Collective insights'],
      },
      {
        id: 'astrology-premium-personal-life-calendar',
        name: 'Personal Life Calendar',
        description: 'Favorable & unfavorable days marked',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Yearly',
        level: 'Planning',
        features: ['Daily guidance', 'Favorable periods', 'Event planning', 'Life optimization'],
      },
      {
        id: 'astrology-premium-special-predictive-reports',
        name: 'Special Predictive Reports',
        description: '5-year / 10-year comprehensive forecasts',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Long-term',
        level: 'Forecast',
        features: ['Long-term predictions', 'Major life events', 'Career milestones', 'Relationship timing'],
      },
      {
        id: 'astrology-premium-astrology-for-pets',
        name: 'Astrology for Pets',
        description: 'Pet personality and health insights',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Custom',
        level: 'Pet Care',
        features: ['Pet personality', 'Health insights', 'Behavioral patterns', 'Care guidance'],
      },
      {
        id: 'astrology-premium-astrology-gift-cards',
        name: 'Astrology Gift Cards',
        description: 'Perfect for birthdays, weddings, new ventures',
        price: 0,
        displayPrice: 'Contact Us',
        duration: 'Gift',
        level: 'Special',
        features: ['Gift certificates', 'Flexible values', 'Special occasions', 'Thoughtful presents'],
      },
    ],
  },
};

function flattenDomainCatalog(
  domain: ServiceDomain,
  categories: Record<string, CatalogCategoryDefinition>
): CatalogService[] {
  const items: CatalogService[] = [];
  for (const [categoryKey, category] of Object.entries(categories)) {
    for (const service of category.services) {
      items.push({
        ...service,
        domain,
        categoryKey,
        categoryTitle: category.title,
      });
    }
  }
  return items;
}

export const SERVICE_CATALOG: readonly CatalogService[] = [
  ...flattenDomainCatalog('reiki', REIKI_SERVICE_CATALOG),
  ...flattenDomainCatalog('astrology', ASTROLOGY_SERVICE_CATALOG),
];

export const SERVICE_CATALOG_BY_ID: ReadonlyMap<string, CatalogService> = new Map(
  SERVICE_CATALOG.map((service) => [service.id, service])
);

/**
 * Resolves a service from the server-side catalogue by stable service ID.
 * Throws ServiceCatalogError when the ID is malformed or not found.
 */
export function getServiceById(serviceId: unknown): CatalogService {
  if (typeof serviceId !== 'string') {
    throw new ServiceCatalogError('INVALID_SERVICE_ID', 'Service ID must be a non-empty string', 400);
  }

  const normalizedId = serviceId.trim();
  if (!normalizedId) {
    throw new ServiceCatalogError('INVALID_SERVICE_ID', 'Service ID must be a non-empty string', 400);
  }

  const service = SERVICE_CATALOG_BY_ID.get(normalizedId);
  if (!service) {
    throw new ServiceCatalogError(
      'SERVICE_NOT_FOUND',
      `Unknown service ID: ${normalizedId}`,
      404
    );
  }

  return service;
}
