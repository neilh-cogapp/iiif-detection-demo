"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  UnifiedDetector,
  getDetector,
  createDetector,
  type ModelType,
  type DetectorConfig,
  DEFAULT_MODELS,
  ALL_MODEL_TYPES,
} from "@/lib/detector-unified";
import type { DetectionResult } from "@/types/detection";

interface UseColorChartDetectorOptions {
  /** Auto-load the model on mount */
  autoLoad?: boolean;
  /** Model type to use */
  modelType?: ModelType;
  /** Custom HuggingFace model ID */
  modelId?: string;
  /** Confidence threshold (0-1) */
  confThreshold?: number;
  /** IoU threshold for NMS (0-1) */
  iouThreshold?: number;
}

interface UseColorChartDetectorReturn {
  /** Whether the model is loaded and ready */
  isReady: boolean;
  /** Whether the model is currently loading */
  isLoading: boolean;
  /** Model-weight download progress (0–1) while loading */
  loadProgress: number;
  /** Whether detection is in progress */
  isDetecting: boolean;
  /** Any error that occurred */
  error: Error | null;
  /** Load the model manually */
  load: () => Promise<void>;
  /** Run detection on an image */
  detect: (
    image: HTMLImageElement | HTMLCanvasElement | ImageBitmap | string
  ) => Promise<DetectionResult | null>;
  /** Latest detection result */
  result: DetectionResult | null;
  /** Clear the current result */
  clear: () => void;
  /** Current model configuration */
  modelConfig: DetectorConfig | null;
  /** Available model types */
  availableModels: typeof DEFAULT_MODELS;
}

/**
 * React hook for color chart detection using transformers.js.
 * Supports the RF-DETR and YOLO26 models.
 * Handles model loading and inference lifecycle.
 */
export function useColorChartDetector(
  options: UseColorChartDetectorOptions = {}
): UseColorChartDetectorReturn {
  const envModelType = process.env.NEXT_PUBLIC_MODEL_TYPE;
  const defaultModelType: ModelType = ALL_MODEL_TYPES.includes(
    envModelType as ModelType
  )
    ? (envModelType as ModelType)
    : "rfdetr-nano";
  const {
    autoLoad = true,
    modelType = defaultModelType,
    modelId,
    confThreshold,
    iouThreshold,
  } = options;

  const detectorRef = useRef<UnifiedDetector | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [loadProgress, setLoadProgress] = useState(0);
  const [isDetecting, setIsDetecting] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [result, setResult] = useState<DetectionResult | null>(null);
  const [modelConfig, setModelConfig] = useState<DetectorConfig | null>(null);

  // Initialize detector when config changes
  useEffect(() => {
    const config: Partial<DetectorConfig> = {
      modelType,
      confThreshold,
      iouThreshold,
    };

    if (modelId) {
      config.modelId = modelId;
    }

    // Create new detector if config changed
    if (modelId) {
      detectorRef.current = createDetector(config);
    } else {
      detectorRef.current = getDetector(config);
    }

    // Reset state for new detector using microtask to avoid cascading renders
    queueMicrotask(() => {
      setIsReady(false);
      setError(null);
      setModelConfig(detectorRef.current?.modelConfig ?? null);

      // Check if already loaded
      if (detectorRef.current?.loaded) {
        setIsReady(true);
      }
    });

    return () => {
      // Dispose custom detector
      if (modelId && detectorRef.current) {
        detectorRef.current.dispose();
      }
    };
  }, [modelType, modelId, confThreshold, iouThreshold]);

  const loadModel = useCallback(async () => {
    if (!detectorRef.current || isLoading || isReady) return;

    setIsLoading(true);
    setLoadProgress(0);
    setError(null);

    try {
      await detectorRef.current.load((fraction) => setLoadProgress(fraction));
      setIsReady(true);
      setModelConfig(detectorRef.current?.modelConfig ?? null);
    } catch (err) {
      console.error("Failed to load model:", err);
      setError(err instanceof Error ? err : new Error("Failed to load model"));
    } finally {
      setIsLoading(false);
    }
  }, [isLoading, isReady]);

  // Auto-load if enabled
  useEffect(() => {
    if (autoLoad && detectorRef.current && !isReady && !isLoading) {
      loadModel();
    }
  // oxlint-disable-next-line react/exhaustive-effect-dependencies, react-hooks/exhaustive-deps
  }, [autoLoad, isReady, isLoading]);

  const detect = useCallback(
    async (
      image: HTMLImageElement | HTMLCanvasElement | ImageBitmap | string
    ): Promise<DetectionResult | null> => {
      if (!detectorRef.current || !isReady) {
        setError(new Error("Model not ready"));
        return null;
      }

      setIsDetecting(true);
      setError(null);

      try {
        const detectionResult = await detectorRef.current.detect(image, {
          confThreshold,
          iouThreshold,
        });
        setResult(detectionResult);
        return detectionResult;
      } catch (err) {
        console.error("Detection failed:", err);
        const error = err instanceof Error ? err : new Error("Detection failed");
        setError(error);
        return null;
      } finally {
        setIsDetecting(false);
      }
    },
    [isReady, confThreshold, iouThreshold]
  );

  const clear = useCallback(() => {
    setResult(null);
    setError(null);
  }, []);

  return {
    isReady,
    isLoading,
    loadProgress,
    isDetecting,
    error,
    load: loadModel,
    detect,
    result,
    clear,
    modelConfig,
    availableModels: DEFAULT_MODELS,
  };
}

// Re-export types for convenience
export type { ModelType, DetectorConfig };
export { DEFAULT_MODELS };
