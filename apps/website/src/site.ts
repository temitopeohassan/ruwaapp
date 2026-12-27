/**
 * Details that change around launch. Empty values stay hidden: with no store
 * links the page says the app is on its way instead of showing dead buttons.
 */
export const site = {
  playStoreUrl: '',
  appStoreUrl: '',
  contactEmail: '',
};

export const isLive = Boolean(site.playStoreUrl || site.appStoreUrl);
