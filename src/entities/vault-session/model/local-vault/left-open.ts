let isLeftOpen = false;

/**
 * Whether a folder was open as the app's screens went for a page that has none of it (What's new, the guide). It opens
 * again as they come back: that is no launch, so nobody is asked which. Gone with the window.
 */
export const leftOpen = {
  read: () => isLeftOpen,
  note: (isOpen: boolean) => {
    isLeftOpen = isOpen;
  },
};
