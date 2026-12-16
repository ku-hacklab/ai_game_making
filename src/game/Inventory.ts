export type Category = 'weapons' | 'items' | 'orbs';
export interface ItemDef {
  id: string;
  name: string;
  category: Category;
  description: string;
  icon: string;
  rarity: 'common' | 'rare' | 'relic';
  stackable: boolean;
  maxStack: number;
  damage?: number;
  aether?: number;
  cooldown?: number;
  slot?: number;
}

function weapon(id: string, name: string, damage: number, rarity: ItemDef['rarity'], description: string): ItemDef {
  return { id, name, damage, rarity, description, icon: id, category: 'weapons', stackable: false, maxStack: 1 };
}
function orb(id: string, name: string, slot: number, aether: number, cooldown: number, description: string): ItemDef {
  return { id, name, slot, aether, cooldown, description, icon: id, category: 'orbs',
    rarity: slot > 2 ? 'relic' : 'rare', stackable: false, maxStack: 1 };
}

export const catalog: readonly ItemDef[] = [
  weapon('wpn_0_club', 'Oak Club', 18, 'common', 'Carved by your father from the old oak beside the village well.'),
  weapon('wpn_1_frost_club', 'Frost Club', 26, 'rare', 'Ice from Frostfang’s valley still clings to the iron bands.'),
  weapon('wpn_2_rift_blade', 'Rift Blade', 35, 'rare', 'A sliver of the rift that swallowed the obsidian forest.'),
  weapon('wpn_3_solar_greatsword', 'Solar Greatsword', 46, 'relic', 'The Phoenix left a spark of daylight in its golden edge.'),
  { id: 'flask', name: 'Ember Flask', category: 'items', icon: 'flask', rarity: 'common', stackable: true,
    maxStack: 5, description: 'A draught warmed by the last embers of the village hearth.' },
  { id: 'whetstone', name: 'Whetstone', category: 'items', icon: 'whetstone', rarity: 'rare', stackable: true,
    maxStack: 5, description: 'A shard of volcanic glass. Use it for a temporary damage bonus.' },
  { id: 'charm', name: 'Ash Charm', category: 'items', icon: 'charm', rarity: 'rare', stackable: false,
    maxStack: 1, description: 'A sealed pinch of sacred ash. Its blessing lasts while carried.' },
  orb('glacial', 'Glacial Sovereign', 1, 25, 4.5, 'Summon an ice spear that freezes foes and slows the ground beneath them.'),
  orb('cleave', 'Dimension Cleave', 2, 35, 6, 'Open a rift that cuts through everything in its path.'),
  orb('phoenix', 'Phoenix Inferno', 3, 40, 8, 'Call a blazing phoenix to sweep the field and set enemies alight.'),
  orb('chrono', 'Chrono Rebirth', 4, 100, 60, 'Turn back time and reclaim the last eight seconds.'),
];
const defs = new Map(catalog.map(d => [d.id, d]));
const key = 'emberbound.inventory.v1';
export const bossDrops = {
  frostfang: ['wpn_1_frost_club', 'glacial'], mantis: ['wpn_2_rift_blade', 'cleave'],
  phoenix: ['wpn_3_solar_greatsword', 'phoenix'], ignis_rex: ['chrono'],
};
type Slots = [string | null, string | null, string | null, string | null];
const validSlot = (n: number) => Number.isInteger(n) && n >= 1 && n <= 4;

export class Inventory {
  private counts = new Map([['wpn_0_club', 1], ['flask', 3]]);
  private weapon: string | null = 'wpn_0_club';
  private quick: string | null = 'flask';
  private slots: Slots = [null, null, null, null];
  private listeners = new Set<() => void>();
  readonly maxHP = 120;
  private health = this.maxHP;
  private buff = 0;

  constructor() {
    try {
      const data = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (data?.version !== 1 || !Array.isArray(data.counts) || !Array.isArray(data.slots)
        || data.slots.length !== 4 || !Number.isFinite(data.hp) || data.hp < 0 || data.hp > this.maxHP) return;
      const counts = new Map<string, number>();
      for (const entry of data.counts) {
        if (!Array.isArray(entry) || entry.length !== 2) return;
        const [id, n] = entry;
        const def = defs.get(id);
        if (!def || counts.has(id) || !Number.isInteger(n) || n < 1 || n > def.maxStack) return;
        counts.set(id, n);
      }
      const owns = (id: string, category: Category) => counts.has(id) && defs.get(id)?.category === category;
      if (data.weapon !== null && !owns(data.weapon, 'weapons')) return;
      const assigned = data.slots.filter((id: unknown) => id !== null);
      if (new Set(assigned).size !== assigned.length || !assigned.every((id: string) => owns(id, 'orbs'))) return;
      this.quick = owns(data.quick, 'items') && defs.get(data.quick)?.stackable ? data.quick :
        counts.has('flask') ? 'flask' : counts.has('whetstone') ? 'whetstone' : null;
      this.counts = counts;
      this.weapon = data.weapon;
      this.slots = data.slots;
      this.health = data.hp;
    } catch { /* Storage can be unavailable in embedded builds. */ }
  }

  get equippedWeapon() { return this.weapon; }
  get equippedOrbs(): Readonly<Slots> { return this.slots; }
  get quickSlot() { return this.quick; }
  get hp() { return this.health; }
  get maxStamina() { return this.has('charm') ? 110 : 100; }
  get damage() { return (defs.get(this.weapon ?? '')?.damage ?? 0) * (this.buff > 0 ? 1.1 : 1); }
  count(id: string) { return this.counts.get(id) ?? 0; }
  has(id: string) { return this.count(id) > 0; }

  onChange(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed() {
    try {
      localStorage.setItem(key, JSON.stringify({ version: 1, counts: [...this.counts],
        weapon: this.weapon, quick: this.quick, slots: this.slots, hp: this.health }));
    } catch { /* Keep playing with in-memory state. */ }
    this.listeners.forEach(fn => fn());
    return true;
  }

  add(id: string, n = 1) {
    const def = defs.get(id);
    if (!def || !Number.isInteger(n) || n <= 0 || this.count(id) >= def.maxStack) return false;
    if (!this.quick && def.category === 'items' && def.stackable) this.quick = id;
    this.counts.set(id, Math.min(this.count(id) + n, def.maxStack));
    return this.changed();
  }

  remove(id: string, n = 1) {
    if (!Number.isInteger(n) || n <= 0 || this.count(id) < n) return false;
    if (this.count(id) > n) this.counts.set(id, this.count(id) - n);
    else {
      this.counts.delete(id);
      if (this.quick === id) this.quick = catalog.find(d => d.category === 'items' && d.stackable && this.has(d.id))?.id ?? null;
      if (this.weapon === id) this.weapon = null;
      this.slots.forEach((v, i) => { if (v === id) this.slots[i] = null; });
    }
    return this.changed();
  }

  equipWeapon(id: string) {
    if (!this.has(id) || defs.get(id)?.category !== 'weapons') return false;
    this.weapon = id;
    return this.changed();
  }

  /** Only auto-equips a newly awarded weapon if its base damage exceeds the currently equipped weapon. */
  equipWeaponIfStronger(id: string) {
    if (!this.has(id) || defs.get(id)?.category !== 'weapons') return false;
    const newDmg = defs.get(id)?.damage ?? 0;
    const curDmg = defs.get(this.weapon ?? '')?.damage ?? 0;
    if (newDmg > curDmg) {
      this.weapon = id;
      return this.changed();
    }
    return false;
  }

  /** Refills Ember Flasks up to targetCount (used when resting at a Hearthfire Shrine). */
  refillFlasks(targetCount: number) {
    const def = defs.get('flask');
    if (!def) return false;
    const desired = Math.min(def.maxStack, Math.max(this.count('flask'), targetCount));
    if (desired === this.count('flask')) return false;
    this.counts.set('flask', desired);
    if (!this.quick) this.quick = 'flask';
    return this.changed();
  }

  /** Cleanly resets inventory to New Game starter state (Oak Club + 3 Ember Flasks, no orbs/charms). */
  reset() {
    this.counts = new Map([['wpn_0_club', 1], ['flask', 3]]);
    this.weapon = 'wpn_0_club';
    this.quick = 'flask';
    this.slots = [null, null, null, null];
    this.health = this.maxHP;
    this.buff = 0;
    this.changed();
  }

  // Public slot numbers match the 1–4 key bindings.
  equipOrb(slot: number, id: string) {
    if (!validSlot(slot) || !this.has(id) || defs.get(id)?.category !== 'orbs') return false;
    const old = this.slots.indexOf(id);
    if (old >= 0) this.slots[old] = this.slots[slot - 1];
    this.slots[slot - 1] = id;
    return this.changed();
  }

  unequipOrb(slot: number) {
    if (!validSlot(slot) || !this.slots[slot - 1]) return false;
    this.slots[slot - 1] = null;
    return this.changed();
  }

  setQuickSlot(id: string) {
    const item = defs.get(id);
    if (!this.has(id) || item?.category !== 'items' || !item.stackable) return false;
    this.quick = id;
    return this.changed();
  }

  revive() {
    this.health = this.maxHP;
    this.changed();
  }

  takeDamage(amount: number) {
    if (!Number.isFinite(amount) || amount <= 0) return false;
    this.health = Math.max(0, this.health - amount);
    return this.changed();
  }

  useItem(id: string) {
    if (!this.has(id)) return false;
    if (id === 'flask' && this.health > 0 && this.health < this.maxHP) {
      this.health = Math.min(this.maxHP, this.health + this.maxHP * 0.65);
    } else if (id === 'whetstone') this.buff = 60;
    else return false;
    return this.remove(id);
  }

  advance(dt: number) {
    if (this.buff > 0 && (this.buff -= dt) <= 0) this.changed();
  }

  grantBossLoot(boss: keyof typeof bossDrops) {
    for (const id of bossDrops[boss]) this.add(id);
  }

  grantAll() {
    for (const item of catalog) this.add(item.id, item.maxStack);
  }
}
