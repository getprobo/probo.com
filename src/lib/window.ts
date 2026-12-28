import { isClient } from "./env.ts";

export const windowWidth = () => {
  return isClient() ? window.innerWidth : 600;
};

/**
 * Phones and tablets cannot sustain our continuous decorative animations
 * without stalling scroll and taps. `any-pointer` also catches an iPad with a
 * trackpad attached.
 */
export const isTouchDevice = () => {
  return isClient() && window.matchMedia("(any-pointer: coarse)").matches;
};
