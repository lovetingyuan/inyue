import { Capacitor } from "@capacitor/core";
import type { PiniaColadaOptions } from "@pinia/colada";
import { PiniaColadaRetry } from "@pinia/colada-plugin-retry";

export default {
  plugins: [PiniaColadaRetry({ retry: 1 })],
  queryOptions: {
    refetchOnWindowFocus: () => !Capacitor.isNativePlatform(),
  },
} satisfies PiniaColadaOptions;
