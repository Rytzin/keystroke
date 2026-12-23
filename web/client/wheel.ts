import { find, findAll } from './dom';

const SPIN_MS = 700;
const REVEAL_RADIUS = 260;

export interface Wheel {
  activeTab(): string;
  // Jumps to a tab without spinning, for returning to where a reload left off.
  show(tab: string): void;
}

export function setUpWheel(onTabChange: () => void): Wheel {
  const wheel = find('.wheel');
  const hint = find('.wheel-hint');
  const labels = findAll<SVGTextElement>('.spoke-label');
  const panels = findAll('.tab-panel');
  const tabs = panels.map((panel) => panel.dataset.tab ?? '');
  const step = 360 / tabs.length;
  // How many places the wheel has turned. It keeps counting past a full turn,
  // so the wheel never winds back.
  let turns = 0;
  let isSpinning = false;
  let isPointerNear = true;

  function activeTab(): string {
    const index = ((-turns % tabs.length) + tabs.length) % tabs.length;
    return tabs[index];
  }

  function turnWheel(): void {
    const rotation = turns * step;
    wheel.style.setProperty('--wheel-rotation', `${rotation}deg`);
    // Labels fade as they turn away from the top.
    for (const label of labels) {
      const radians = ((Number(label.dataset.angle) + rotation) * Math.PI) / 180;
      label.style.opacity = String(Math.max(0, Math.cos(radians)));
    }
  }

  // Out of the graph's way until the pointer comes near.
  function updateTuck(): void {
    const isTucked = activeTab() === 'Graph' && !isPointerNear;
    wheel.classList.toggle('wheel-tucked', isTucked);
    hint.classList.toggle('wheel-tucked', isTucked);
  }

  function updatePanels(): void {
    for (const panel of panels) {
      panel.style.display = panel.dataset.tab === activeTab() ? 'flex' : 'none';
    }
    updateTuck();
  }

  function spin(direction: 1 | -1): void {
    if (isSpinning) {
      return;
    }
    isSpinning = true;
    turns += direction;
    turnWheel();
    setTimeout(() => {
      updatePanels();
      onTabChange();
    }, SPIN_MS / 2);
    setTimeout(() => {
      isSpinning = false;
    }, SPIN_MS);
  }

  function setPointerNear(isNear: boolean): void {
    if (isNear !== isPointerNear) {
      isPointerNear = isNear;
      updateTuck();
    }
  }

  wheel.addEventListener('click', (event) => {
    const { left, width } = wheel.getBoundingClientRect();
    // Clicking a side pulls the wheel down there, so the right side turns it
    // counter-clockwise.
    spin(event.clientX >= left + width / 2 ? -1 : 1);
  });
  wheel.addEventListener('keydown', (event) => {
    if (['Enter', ' ', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      spin(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      spin(-1);
    }
  });
  wheel.addEventListener('focus', () => setPointerNear(true));
  window.addEventListener('mousemove', (event) => {
    const distance = Math.hypot(event.clientX - window.innerWidth / 2, event.clientY - window.innerHeight);
    setPointerNear(distance < REVEAL_RADIUS);
  });

  turnWheel();
  updatePanels();

  return {
    activeTab,
    show(tab) {
      const index = tabs.indexOf(tab);
      if (index < 0) {
        return;
      }
      turns = -index;
      wheel.classList.add('wheel-instant');
      turnWheel();
      updatePanels();
      // Reading the size applies the change now, before animation is allowed
      // again.
      void wheel.offsetWidth;
      wheel.classList.remove('wheel-instant');
    },
  };
}
