import { createContext, useContext } from 'react';

/** True inside an AdminHub tab: page shells then render only their content (the hub already draws the layout). */
export const EmbedContext = createContext(false);
export const useEmbedded = () => useContext(EmbedContext);
