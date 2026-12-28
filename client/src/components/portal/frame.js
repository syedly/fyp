import { createContext, useContext } from 'react';

/** True inside a PortalFrame: PageNav then draws a slim page bar instead of its own top navigation. */
export const FrameContext = createContext(false);
export const useInPortal = () => useContext(FrameContext);
