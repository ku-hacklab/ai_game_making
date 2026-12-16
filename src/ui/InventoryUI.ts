import { catalog, type Inventory, type ItemDef, type Category } from '../game/Inventory';
import { icon } from './icons';
import './inventory.css';

const tabs: Category[] = ['weapons', 'items', 'orbs'];
const find = (id: string | null) => catalog.find(d => d.id === id);
function stats(d: ItemDef) {
  if (d.damage) return 'Damage · ' + d.damage;
  if (d.slot) return `${d.aether} Aether · ${d.cooldown}s cooldown`;
  if (d.id === 'flask') return 'Restores 65% of max HP';
  return d.id === 'charm' ? '+10 max stamina · Passive' : '+10% damage · 60s';
}
const tip = (d: ItemDef) => d.name + ' — ' + stats(d);

export class InventoryUI {
  private dialog = document.createElement('dialog');
  private hud = document.createElement('button');
  private category: Category = 'weapons';
  private selected = '';
  private armed = false;
  private locked = false;
  private audio?: AudioContext;
  private live = document.createElement('div');
  private page = document.createElement('div');

  constructor(private bag: Inventory, private canvas: HTMLCanvasElement, private pause: (open: boolean) => void) {
    this.dialog.id = 'inventory';
    this.dialog.setAttribute('aria-label', 'Inventory');
    this.hud.id = 'belt';
    this.hud.title = 'Open inventory (I)';
    this.live.className = 'message';
    this.live.setAttribute('aria-live', 'polite');
    this.page.className = 'page';
    this.dialog.append(this.page, this.live);
    document.body.append(this.hud, this.dialog);
    this.hud.onclick = () => this.toggle();
    this.dialog.oncancel = e => { e.preventDefault(); this.toggle(); };
    this.page.onclick = event => {
      const btn = (event.target as Element).closest('button');
      if (!btn) return;
      const { tab, pick, action, slot } = btn.dataset;
      if (tab) this.switchTab(Number(tab));
      else if (pick) this.select(pick);
      else if (action === 'close') this.toggle();
      else if (action) this.act(action);
      else if (slot) {
        if (this.armed) this.assign(Number(slot), this.selected);
        else {
          const id = this.bag.equippedOrbs[Number(slot) - 1];
          if (id) this.select(id);
        }
      }
    };
    this.page.ondragstart = e => {
      const id = (e.target as HTMLElement).dataset.pick;
      if (id) e.dataTransfer?.setData('text/plain', id);
    };
    this.page.ondragover = e => {
      if ((e.target as Element).closest('[data-slot]')) e.preventDefault();
    };
    this.page.ondrop = e => {
      e.preventDefault();
      const slot = (e.target as Element).closest<HTMLElement>('[data-slot]')?.dataset.slot;
      if (slot) this.assign(Number(slot), e.dataTransfer?.getData('text/plain') ?? '');
    };
    addEventListener('keydown', e => this.key(e), true);
    bag.onChange(() => this.render());
    this.render();
  }

  private sound(kind: 'page' | 'click' | 'equip') {
    if (!window.AudioContext) return;
    const ctx = this.audio ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime;
    const gain = ctx.createGain();
    gain.connect(ctx.destination);
    const duration = kind === 'click' ? 0.05 : 0.18;
    gain.gain.setValueAtTime(0.045, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    if (kind === 'page') {
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, Math.floor(duration * ctx.sampleRate), ctx.sampleRate);
      const data = src.buffer.getChannelData(0);
      for (let i = 1; i < data.length; i++) data[i] = data[i - 1] * 0.78 + Math.random() - 0.5;
      src.connect(gain);
      src.start();
    } else {
      const osc = ctx.createOscillator();
      osc.frequency.value = kind === 'click' ? 320 : 1350;
      osc.frequency.exponentialRampToValueAtTime(kind === 'click' ? 120 : 1900, t + duration);
      osc.connect(gain);
      osc.start();
      osc.stop(t + duration);
    }
  }

  private toggle() {
    this.sound('page');
    this.armed = false;
    this.live.textContent = '';
    if (this.dialog.open) {
      this.dialog.close();
      this.pause(false);
      this.hud.blur();
      if (this.locked) this.canvas.requestPointerLock?.()?.catch(() => {});
    } else {
      this.locked = document.pointerLockElement === this.canvas;
      if (this.locked) document.exitPointerLock();
      this.pause(true);
      this.dialog.showModal();
      this.render();
      this.focusSelected();
    }
  }

  private key(e: KeyboardEvent) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (!this.dialog.open && e.code !== 'KeyI') {
      if (e.code === 'KeyQ' && !e.repeat && this.bag.useItem(this.bag.quickSlot ?? '')) this.flash(this.hud);
      return;
    }
    e.stopImmediatePropagation();
    if (e.code === 'Tab') return;
    if (e.code === 'Enter' || e.code === 'Space') return; // native buttons
    e.preventDefault();
    if (e.code === 'KeyI' || e.code === 'Escape') {
      if (!e.repeat) this.toggle();
      return;
    }
    const num = Number(e.key);
    if (num >= 1 && num <= 4) {
      if (this.armed) this.assign(num, this.selected);
      else if (num <= 3) this.switchTab(num - 1);
      return;
    }
    if (e.code === 'KeyQ' || e.code === 'KeyE') {
      this.switchTab((tabs.indexOf(this.category) + (e.code === 'KeyQ' ? 2 : 1)) % 3);
      return;
    }
    const directions: Record<string, number> = { ArrowLeft: -1, KeyA: -1, ArrowRight: 1, KeyD: 1,
      ArrowUp: -5, KeyW: -5, ArrowDown: 5, KeyS: 5 };
    const step = directions[e.code];
    if (!step) return;
    const cells = [...this.page.querySelectorAll<HTMLButtonElement>('[role=gridcell]')];
    const index = Math.max(0, cells.findIndex(c => c === document.activeElement));
    cells[(index + step + cells.length) % cells.length].focus();
  }

  private focusSelected() {
    const el = this.page.querySelector<HTMLElement>('[aria-selected=true][role=gridcell]') ??
      this.page.querySelector<HTMLElement>('[aria-selected=true]');
    el?.focus({ preventScroll: true });
  }

  private switchTab(index: number) {
    this.category = tabs[index];
    this.armed = false;
    this.live.textContent = '';
    this.sound('click');
    this.render();
    this.focusSelected();
  }

  private select(id: string) {
    const item = find(id);
    if (!item) return;
    this.category = item.category;
    this.selected = id;
    this.armed = item.category === 'orbs';
    this.live.textContent = '';
    this.sound('click');
    this.render();
    this.focusSelected();
  }

  private assign(slot: number, id: string) {
    if (!this.bag.equipOrb(slot, id)) return;
    this.category = 'orbs';
    this.selected = id;
    this.armed = false;
    this.render();
    this.focusSelected();
    this.live.textContent = `Equipped ${find(id)?.name} · Slot ${slot}`;
    this.sound('equip');
  }

  private flash(element: HTMLElement | null) {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      element?.animate([{ filter: 'brightness(2.6)' }, { filter: 'brightness(1)' }], 340);
  }

  private act(action: string) {
    const d = find(this.selected);
    if (!d) return;
    const slot = this.bag.equippedOrbs.indexOf(d.id);
    this.armed = false;
    if (action === 'quick') {
      this.bag.setQuickSlot(d.id);
      this.live.textContent = 'Equipped ' + d.name + ' · Q';
    } else if (action === 'use') {
      if (!this.bag.useItem(d.id)) {
        this.live.textContent = 'Already at full health';
        return;
      }
      this.flash(this.page.querySelector(`[data-pick="${d.id}"]`) ?? this.page.querySelector('.slots'));
      this.live.textContent = 'Used ' + d.name;
    } else if (action === 'remove') {
      this.bag.unequipOrb(slot + 1);
      this.live.textContent = 'Unequipped ' + d.name;
    } else if (d.slot) {
      this.assign(d.slot, d.id);
      return;
    } else {
      this.bag.equipWeapon(d.id);
      this.live.textContent = 'Equipped ' + d.name;
    }
    this.sound('equip');
    this.focusSelected();
  }

  private bar(hud: boolean) {
    const weapon = find(this.bag.equippedWeapon);
    const orbs = this.bag.equippedOrbs.map((id, i) => {
      const d = find(id);
      const label = 'Slot ' + (i + 1) + ' · ' + (d ? tip(d) : 'Empty');
      const content = `<kbd>${i + 1}</kbd>${d ? icon(d.icon) : ''}`;
      return hud ? `<span title="${label}">${content}</span>` :
        `<button data-slot="${i + 1}" title="${label}" aria-label="${label}">${content}</button>`;
    }).join('');
    if (hud) {
      const quick = this.bag.quickSlot;
      const consumable = (id: string) => `<span title="${find(id)?.name}">${icon(id)}${quick === id ? '<kbd>Q</kbd>' : ''}<strong>${this.bag.count(id)}</strong></span>`;
      return `<b>HP ${this.bag.hp}/${this.bag.maxHP}</b>${orbs}${consumable('flask')}${quick && quick !== 'flask' ? consumable(quick) : ''}<b>I · Bag</b>`;
    }
    return `<button class="held" data-pick="${weapon?.id ?? ''}" title="${weapon?.name ?? 'Empty'}">
      ${weapon ? icon(weapon.icon) : ''}<b>${weapon?.name ?? 'Unarmed'}</b></button>${orbs}`;
  }

  private detail(d: ItemDef) {
    const equipped = this.bag.equippedWeapon === d.id || this.bag.equippedOrbs.includes(d.id) || this.bag.quickSlot === d.id;
    let action = '';
    if (d.category === 'items') {
      if (d.stackable) action = '<button data-action="use">Use</button>' +
        (equipped ? '' : '<button data-action="quick">Equip to Q</button>');
    } else if (!equipped) action = '<button data-action="equip">Equip</button>';
    else if (d.slot) action = '<button data-action="remove">Unequip</button>';
    return `<div class="seal ${d.rarity}">${icon(d.icon)}</div><small>${d.rarity}</small>
      <h2>${d.name}</h2><p>${d.description}</p><strong>${stats(d)}</strong>
      ${d.id === 'flask' ? `<p>HP ${this.bag.hp} / ${this.bag.maxHP}</p>` : ''}
      ${d.slot ? `<p>${this.armed ? 'Press 1–4 or tap a slot' : 'Drag to a slot or select to assign'}</p>` : ''}
      ${action}`;
  }

  private render() {
    this.hud.innerHTML = this.bar(true);
    this.hud.setAttribute('aria-label', `Inventory, I. Quick slot Q: ${find(this.bag.quickSlot)?.name ?? 'Empty'}. HP ${this.bag.hp}. ${this.bag.count('flask')} Ember Flasks. ` +
      this.bag.equippedOrbs.map(id => find(id)?.name ?? 'Empty').join(', '));
    if (!this.dialog.open) return;
    const items = catalog.filter(d => d.category === this.category && this.bag.has(d.id));
    const current = items.find(d => d.id === this.selected) ?? items[0];
    this.selected = current?.id ?? '';
    const cells = Array.from({ length: 15 }, (_, i) => {
      const d = items[i];
      if (!d) return '<button class="cell" tabindex="-1" role="gridcell" aria-label="Empty" aria-disabled="true"></button>';
      const equipped = this.bag.equippedWeapon === d.id || this.bag.equippedOrbs.includes(d.id) || this.bag.quickSlot === d.id;
      return `<button class="cell ${d.rarity}" role="gridcell" tabindex="${d === current ? 0 : -1}"
        aria-label="${tip(d)}" title="${tip(d)}" aria-selected="${d === current}" draggable="${!!d.slot}" data-pick="${d.id}">
        ${icon(d.icon)}${d.stackable ? '<b>' + this.bag.count(d.id) + '</b>' : ''}
        ${equipped ? '<em>Equipped</em>' : ''}</button>`;
    });
    this.page.innerHTML = `<header><h1>Inventory</h1><button aria-label="Close inventory" data-action="close">×</button></header>
      <nav role="tablist" aria-label="Categories">${tabs.map((tab, i) =>
        `<button role="tab" data-tab="${i}" aria-selected="${tab === this.category}">${icon(tab)}${tab}</button>`).join('')}</nav>
      <section><div class="sectionTitle">${this.category}<small>${items.length} / 15</small></div>
        <div class="slots" role="grid" aria-label="${this.category}">${[0,5,10].map(i =>
          '<div role="row">' + cells.slice(i,i+5).join('') + '</div>').join('')}</div>
        <p class="hint">${this.armed ? '1–4  Assign orb' : '1–3  Categories'} &nbsp; · &nbsp; Q / E  Cycle</p></section>
      <aside>${current ? this.detail(current) : '<h2>Nothing here yet</h2>'}</aside>
      <footer><small>Equipped</small><div class="loadout">${this.bar(false)}</div></footer>`;
  }
}
