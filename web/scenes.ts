// Several views of the same data (one per filter combination) are rendered up
// front as "scenes", and the page's checkboxes choose which one is visible.
// Both the server and the browser build a scene's id with this function, so a
// checkbox can't ask for one that was never rendered.
export function viewSceneId(prefix: string, view: string): string {
  return view === 'all' ? prefix : `${prefix}-${view}`;
}
