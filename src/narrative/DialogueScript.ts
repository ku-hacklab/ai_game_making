export const LORE_TIPS: readonly string[] = [
  'Tap Right-Click just before a GOLD flash strikes to unleash a Baseball Perfect Parry and bat projectiles back.',
  'CRIMSON flashes cannot be blocked — Dodge-Dash (Shift) through them with invulnerability frames.',
  'CYAN constructs can be cleanly bisected in mid-air with [2] Dimension Cleave for massive Posture breaks.',
  'Combine [1] Glacial Sovereign + [2] Dimension Cleave for a 2.5x Dimensional Shatter overdrive.',
  'Maintain Style Rank A or higher to awaken Parents’ Grace — your orbiting wisps will shield one lethal blow.',
  'Press [Tab] or Middle-Click to lock onto enemies and orbit-strafe around boss combos.',
];

export const DIALOGUE = {
  motherMorning: {
    speaker: 'Mother',
    text: 'The morning light feels so warm today. Stay by our side forever, won’t you?',
    duration: 4.8,
    color: '#9ee8ff',
  },
  fatherInvite: {
    speaker: 'Father',
    text: 'Here — grip this oak club tightly. Show me your footwork before breakfast!',
    duration: 4.5,
    color: '#ffe09e',
  },
  fatherStep1: {
    speaker: 'Father',
    text: 'Good stance! Give me a full 3-Hit Combo — Left-Click three times!',
    duration: 4.2,
    color: '#ffe09e',
  },
  fatherStep2: {
    speaker: 'Father',
    text: 'Watch the CRIMSON windup — you cannot block heavy swings! Tap [Shift] to Dodge through it!',
    duration: 4.6,
    color: '#ff8a8a',
  },
  fatherStep3: {
    speaker: 'Father',
    text: 'Now watch for the GOLD flash — tap Right-Click right before impact to Parry!',
    duration: 4.8,
    color: '#ffd24c',
  },
  fatherProud: {
    speaker: 'Father',
    text: "Haha! Sharp eyes! You're stronger than you know, son.",
    duration: 3.8,
    color: '#ffe09e',
  },
  cataclysmWarn: {
    speaker: 'Father',
    text: 'THE SKY—! Run inside the wardrobe — NOW!',
    duration: 3.4,
    color: '#ff6e4a',
  },
  wardrobePromise: {
    speaker: 'Mother & Father',
    text: 'No matter how dark the world grows... follow our light.',
    duration: 5.0,
    color: '#ffe7b3',
  },
  wispIntroGold: {
    speaker: 'Gold Wisp',
    text: 'We are right behind you. Keep your grip steady.',
    duration: 4.2,
    color: '#ffd56b',
  },
  wispIntroBlue: {
    speaker: 'Sky-Blue Wisp',
    text: 'The beast stole the warmth of this land. Take back the elements — we will guide you.',
    duration: 5.0,
    color: '#7ce8ff',
  },
  afterBoss1: {
    speaker: 'Sky-Blue Wisp',
    text: "Look how brave you've become, my — ah, little warrior! Don't let the cold slow you down.",
    duration: 5.2,
    color: '#7ce8ff',
  },
  afterBoss2: {
    speaker: 'Gold Wisp',
    text: 'Even the horizon yields to your blade. The volcanic spire lies east — ascend!',
    duration: 4.8,
    color: '#ffd56b',
  },
  wingAwakening: {
    speaker: 'Gold & Azure Wisps',
    text: 'Spread your wings. Fly higher than we ever could!',
    duration: 5.0,
    color: '#ffe299',
  },
  climaxReveal: {
    speaker: 'Mother & Father',
    text: 'You found our light all along... Now, our brave child — SAVE OUR WORLD!',
    duration: 6.2,
    color: '#fff0bd',
  },
  rebirthComplete: {
    speaker: 'Emberbound',
    text: 'Time rewinds. The ashes bloom anew.',
    duration: 5.5,
    color: '#ffe49e',
  },
} as const;
