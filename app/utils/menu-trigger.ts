import { nextTick, type Ref } from "vue";

export function createMenuTriggerHandler(renderMenu: Ref<boolean>) {
  return async (event: MouseEvent) => {
    if (renderMenu.value) {
      return;
    }
    // Prevent the native toggle racing the first render. Later clicks use popovertarget.
    event.preventDefault();
    const source = event.currentTarget;
    renderMenu.value = true;
    await nextTick();
    if (source instanceof HTMLButtonElement && !source.disabled) {
      const menu = source.popoverTargetElement;
      if (menu instanceof HTMLElement && !menu.matches(":popover-open")) {
        menu.showPopover({ source });
      }
    }
  };
}
