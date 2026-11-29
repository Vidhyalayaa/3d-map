import './helicopterControls.css';

export interface HelicopterAxes { forward: number; lateral: number }
export interface CircularControlLabels { label?:string; hint?:string; description?:string; caption?:string }
let controlInstance=0;

/** Spring-centred, two-axis cyclic. Collective and yaw remain separate controls. */
export class HelicopterControls {
  private readonly root = document.createElement('div');
  private readonly pad: HTMLButtonElement;
  private readonly knob: HTMLElement;
  private readonly abort = new AbortController();
  private pointer: number | null = null;
  private axes: HelicopterAxes = { forward: 0, lateral: 0 };
  private readonly held = new Set<string>();
  private visible = false;

  constructor(host: HTMLElement, private readonly onChange: (axes: HelicopterAxes) => void, labels:CircularControlLabels={}) {
    this.root.className = 'heli-cyclic';
    this.root.hidden = true;
    this.root.innerHTML = `<div class="heli-cyclic-heading"><strong>Cyclic</strong><span>Drag to tilt</span></div>
      <button type="button" class="heli-cyclic-pad" aria-label="Helicopter cyclic: drag to tilt forward, backward, left or right. Arrow keys work while focused." aria-describedby="heli-cyclic-help">
        <svg viewBox="0 0 160 160" aria-hidden="true" class="heli-cyclic-grid"><circle cx="80" cy="80" r="61"/><circle cx="80" cy="80" r="30"/><path d="M80 15v130M15 80h130m61-57 4-5 4 5m-61 53-5 4 5 4m114-8 5 4-5 4m-53 53-4 5-4-5"/></svg>
        <span class="heli-cyclic-knob" aria-hidden="true"><span></span></span>
      </button><span id="heli-cyclic-help" class="heli-cyclic-caption">Release to level and descend gently</span>`;
    const hintId=`circular-control-help-${++controlInstance}`;
    const caption=this.root.querySelector<HTMLElement>('.heli-cyclic-caption')!;caption.id=hintId;
    if(labels.label)this.root.querySelector('.heli-cyclic-heading strong')!.textContent=labels.label;
    if(labels.hint)this.root.querySelector('.heli-cyclic-heading span')!.textContent=labels.hint;
    if(labels.caption)caption.textContent=labels.caption;
    host.append(this.root);
    this.pad = this.root.querySelector<HTMLButtonElement>('.heli-cyclic-pad')!;
    this.pad.setAttribute('aria-describedby',hintId);
    if(labels.description)this.pad.setAttribute('aria-label',labels.description);
    this.knob = this.root.querySelector<HTMLElement>('.heli-cyclic-knob')!;
    const options = { signal: this.abort.signal };
    this.pad.addEventListener('pointerdown', event => {
      if (!this.visible || (!event.isPrimary&&event.pointerType!=='touch') || event.button !== 0 || this.pointer !== null) return;
      event.preventDefault();
      this.pointer = event.pointerId;
      this.pad.setPointerCapture(event.pointerId);
      this.pad.classList.add('is-active');
      this.move(event);
    }, options);
    this.pad.addEventListener('pointermove', event => {
      if (event.pointerId === this.pointer) { event.preventDefault(); this.move(event); }
    }, options);
    const release = (event: PointerEvent) => {
      if (event.pointerId === this.pointer) this.reset();
    };
    this.pad.addEventListener('pointerup', release, options);
    this.pad.addEventListener('pointercancel', release, options);
    this.pad.addEventListener('lostpointercapture', release, options);
    const keyboard = (event: KeyboardEvent, down: boolean) => {
      if (!this.visible || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) return;
      event.preventDefault();
      event.stopPropagation();
      if (down) this.held.add(event.code); else this.held.delete(event.code);
      this.setAxes(Number(this.held.has('ArrowUp')) - Number(this.held.has('ArrowDown')),
        Number(this.held.has('ArrowRight')) - Number(this.held.has('ArrowLeft')));
    };
    this.pad.addEventListener('keydown', event => keyboard(event, true), options);
    this.pad.addEventListener('keyup', event => keyboard(event, false), options);
    this.pad.addEventListener('blur', () => this.reset(), options);
    window.addEventListener('blur', () => this.reset(), options);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.reset(); }, options);
  }

  setVisible(visible: boolean) {
    if (this.visible === visible) return;
    this.visible = visible;
    this.root.hidden = !visible;
    if (!visible) this.reset();
  }

  private move(event: PointerEvent) {
    const bounds = this.pad.getBoundingClientRect();
    const radius = Math.max(1, (Math.min(bounds.width, bounds.height) - this.knob.offsetWidth) / 2 - 8);
    this.setAxes(-(event.clientY - bounds.top - bounds.height / 2) / radius,
      (event.clientX - bounds.left - bounds.width / 2) / radius);
  }

  private setAxes(forward: number, lateral: number) {
    const length = Math.hypot(forward, lateral);
    if (length > 1) { forward /= length; lateral /= length; }
    // A small centre dead zone avoids creeping when a finger is resting on the knob.
    if (length < .06) { forward = 0; lateral = 0; }
    const radius = Math.max(1, (this.pad.clientWidth - this.knob.offsetWidth) / 2 - 8);
    this.knob.style.transform = `translate(${lateral * radius}px, ${-forward * radius}px)`;
    if (forward === this.axes.forward && lateral === this.axes.lateral) return;
    this.axes = { forward, lateral };
    this.onChange({ ...this.axes });
  }

  private reset() {
    const pointer = this.pointer;
    this.pointer = null;
    this.held.clear();
    if (pointer !== null && this.pad.hasPointerCapture(pointer)) this.pad.releasePointerCapture(pointer);
    this.pad.classList.remove('is-active');
    this.setAxes(0, 0);
  }

  dispose() {
    this.reset();
    this.abort.abort();
    this.root.remove();
  }
}
