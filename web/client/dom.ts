// Lookups for markup the server always renders. A missing element is a bug in
// the page, so it fails here by name instead of as a null somewhere later.
export function find<E extends Element = HTMLElement>(selector: string, root: ParentNode = document): E {
  const element = root.querySelector<E>(selector);
  if (element === null) {
    throw new Error(`The page has no element matching ${selector}`);
  }
  return element;
}

export function findAll<E extends Element = HTMLElement>(selector: string, root: ParentNode = document): E[] {
  return [...root.querySelectorAll<E>(selector)];
}

export function closest(event: Event, selector: string): HTMLElement | null {
  return event.target instanceof Element ? event.target.closest<HTMLElement>(selector) : null;
}

// Shows one of a set of alternatives, each identified by a data attribute.
export function showOnly(elements: Iterable<HTMLElement | SVGElement>, attribute: string, value: string): void {
  for (const element of elements) {
    element.style.display = element.getAttribute(attribute) === value ? 'block' : 'none';
  }
}

export function setAttributes(element: Element, attributes: Record<string, string | number>): void {
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, String(value));
  }
}

export function createSvg(tag: string, attributes: Record<string, string | number>, text = ''): SVGElement {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  setAttributes(element, attributes);
  element.textContent = text;
  return element;
}

// A pointer position in the drawing's own units.
export function toSvgPoint(svg: SVGSVGElement, clientX: number, clientY: number): DOMPoint {
  return new DOMPoint(clientX, clientY).matrixTransform(svg.getScreenCTM()?.inverse());
}

// A row of buttons of which one is active, identified by `attribute`.
export function setUpButtonGroup(attribute: string, onPick: (value: string) => void): void {
  const buttons = findAll<HTMLButtonElement>(`[${attribute}]`);
  for (const button of buttons) {
    button.addEventListener('click', () => {
      for (const other of buttons) {
        other.classList.toggle('active', other === button);
      }
      onPick(button.getAttribute(attribute) ?? '');
    });
  }
}
