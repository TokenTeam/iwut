import { requireOptionalNativeModule } from "expo-modules-core";

export const predictiveBack = requireOptionalNativeModule<{
  configure?(systemBack: boolean, preview: boolean): Promise<void>;
  setRootEnabled(enabled: boolean | null): Promise<void>;
}>("PredictiveBack");
