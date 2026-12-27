/** The words and panels on the screen, except the phone. */
import type { Life } from '../sim/life';
import { clockText, dateText, money } from '../sim/core';
import type { Input } from './input';
import { tr } from './words';

type Child = Node | string | null | undefined | false;
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Record<string, unknown>> = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (k === 'class') e.className = v as string;
    else if (k === 'style') e.style.cssText = v as string;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k in e && k !== 'list') (e as unknown as Record<string, unknown>)[k] = v;
    else e.setAttribute(k, String(v));
  }
  e.append(...children.flat().filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
  return e;
}
export const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

export interface Choice { text: string; go?: () => void; hint?: string; off?: boolean }

export class Hud {
  private toastTime = 0;
  private lines: [string, number][] = [];
  constructor(private readonly life: Life, private readonly input: Input) {}

  update(t: number, sky: string, temp: number, where: string, speed: number | null): void {
    $('clock').textContent = clockText(t);
    $('date').textContent = `${dateText(t)}  ·  ${sky}, ${Math.round(temp)}°C`;
    $('place').textContent = where;
    const L = this.life.ledger;
    $('cash').textContent = money(L.balance('bank') + L.balance('cash'));
    $('card').textContent = `${tr('Card')} ${money(L.balance('card'))}`;
    for (const [k, v] of Object.entries(this.life.need)) {
      const b = $(`need-${k}`);
      if (!b) continue;
      b.style.setProperty('--v', `${Math.round(v)}%`);
      b.classList.toggle('low', v < 25);
    }
    $('needs').hidden = this.life.easy;
    const s = $('speed');
    s.hidden = speed === null;
    if (speed !== null) s.textContent = `${Math.round(speed)} km/h`;
    if (this.toastTime && performance.now() > this.toastTime) {
      $('toast').classList.remove('on');
      this.toastTime = 0;
    }
    const now = performance.now();
    if (this.lines.length && this.lines[0][1] < now) {
      this.lines = this.lines.filter((l) => l[1] >= now);
      $('captions').textContent = this.lines.map((l) => l[0]).join('\n');
    }
  }
  toast(text: string, ms = 4200): void {
    const e = $('toast');
    e.textContent = tr(text);
    e.classList.add('on');
    this.toastTime = performance.now() + ms;
  }
  say(text: string): void {
    this.lines.push([text, performance.now() + 2600 + text.length * 60]);
    if (this.lines.length > 3) this.lines.shift();
    $('captions').textContent = this.lines.map((l) => l[0]).join('\n');
  }
  prompt(text: string | null, more = 0): void {
    const p = $('prompt');
    p.hidden = !text;
    p.onclick = () => this.input.onPress('use');
    const key = `${text}${this.input.mode}${more}`;
    if (text && p.dataset.text !== key) {
      p.dataset.text = key;
      p.replaceChildren(el('kbd', {}, this.input.hint('use')), el('span', {}, tr(text)));
      if (more) p.append(el('button', { class: 'other', onclick: (e: Event) => { e.stopPropagation(); this.input.onPress('other'); }, 'aria-label': tr('Next choice here') }, el('kbd', {}, this.input.hint('other')), `+${more}`));
    }
  }
  guide(text: string | null, sub = ''): void {
    $('guide').hidden = !text;
    if (text) {
      $('guide-text').textContent = text;
      $('guide-sub').textContent = sub;
    }
  }
}

/** A question with a few answers, or a small shop. Returns a function that closes it. */
let open: HTMLElement | null = null;
export const dialogOpen = (): boolean => open !== null;
let whenClosed: (() => void) | null = null;
export function closeDialog(): void {
  open?.remove();
  open = null;
  const w = whenClosed;
  whenClosed = null;
  w?.();
}
export function dialog(title: string, text: string | Node | null, choices: Choice[], o: { wide?: boolean; closed?: () => void; cancel?: string | null } = {}): HTMLElement {
  if (open) {
    const w = whenClosed;
    whenClosed = null;
    open.remove();
    open = null;
    w?.();
  }
  const list = choices.map((c) => el('button', { class: 'choice', disabled: !!c.off, onclick: () => { closeDialog(); c.go?.(); } }, el('span', {}, tr(c.text)), c.hint ? el('small', {}, tr(c.hint)) : null));
  const box = el('div', { class: `dialog${o.wide ? ' wide' : ''}`, role: 'dialog', 'aria-label': tr(title) }, el('h2', {}, tr(title)), typeof text === 'string' ? el('p', {}, tr(text)) : text, el('div', { class: 'choices' }, list, o.cancel === null ? null : el('button', { class: 'choice quiet', onclick: () => closeDialog() }, tr(o.cancel ?? 'Close'))));
  $('layer').append(box);
  open = box;
  whenClosed = o.closed ?? null;
  document.exitPointerLock?.();
  (box.querySelector('button:not([disabled]), input') as HTMLElement | null)?.focus();
  return box;
}
export async function fade(work: () => void | Promise<void>, text = ''): Promise<void> {
  const f = $('fade');
  f.textContent = tr(text);
  f.classList.add('on');
  await new Promise((r) => setTimeout(r, 260));
  await work();
  await new Promise((r) => setTimeout(r, text ? 420 : 120));
  f.classList.remove('on');
}
