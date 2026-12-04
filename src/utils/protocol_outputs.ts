const SCALAR_OUTPUT_CLASS_NAMES = new Set([
  "Boolean",
  "Float",
  "Integer",
  "Scalar",
  "String",
]);

function getClassNameFromRecord(
  record: Record<string, unknown>,
): string {
  const className =
    record.pointerClass ??
    record.outputClassName ??
    record.className ??
    record._class;

  return typeof className === "string"
    ? className.trim()
    : "";
}

export function getOutputClassName(
  output: unknown,
): string {
  if (!output || typeof output !== "object") {
    return "";
  }

  const record =
    output as Record<string, unknown>;

  const directClassName =
    getClassNameFromRecord(record);

  if (directClassName) {
    return directClassName;
  }

  const entries =
    Object.entries(record);

  if (entries.length !== 1) {
    return "";
  }

  const wrappedValue =
    entries[0][1];

  if (
    !wrappedValue ||
    typeof wrappedValue !== "object"
  ) {
    return "";
  }

  return getClassNameFromRecord(
    wrappedValue as Record<string, unknown>,
  );
}

export function isScalarOutputClass(
  className: unknown,
): boolean {
  return SCALAR_OUTPUT_CLASS_NAMES.has(
    String(className ?? "").trim(),
  );
}

// Output objects may exist without a useful specialized viewer.
// Keep these draggable in protocol nodes, but do not offer a dead-end eye.
const OUTPUT_CLASSES_WITHOUT_VIEWER = new Set([
  "CryoloModel",
]);

// Trained models (CryoloModel, TopazModel, CryocareModel…): their class name starts or ends with "Model" and
// nothing shows them. These ones are data with viewers.
const MODEL_CLASSES_WITH_VIEWER = new Set(["CTFModel", "LandmarkModel"]);

function isTrainedModelClass(name: string): boolean {
  return (name.startsWith("Model") || name.endsWith("Model")) && !MODEL_CLASSES_WITH_VIEWER.has(name);
}

export function isOutputWithoutViewerClass(
  className: unknown,
): boolean {
  const name = String(className ?? "").trim();
  return isScalarOutputClass(name) || OUTPUT_CLASSES_WITHOUT_VIEWER.has(name) || isTrainedModelClass(name);
}

export function isOutputWithoutViewer(
  output: unknown,
): boolean {
  return isOutputWithoutViewerClass(getOutputClassName(output));
}

export function isScalarOutput(
  output: unknown,
): boolean {
  return isScalarOutputClass(
    getOutputClassName(output),
  );
}

function getOutputName(
  output: unknown,
): string {
  if (!output || typeof output !== "object") {
    return "";
  }

  const record =
    output as Record<string, unknown>;

  const directName =
    record.outputName ??
    record.name ??
    record._key;

  if (
    typeof directName === "string" &&
    directName.trim()
  ) {
    return directName.trim();
  }

  const entries =
    Object.entries(record);

  if (entries.length === 1) {
    const [
      wrappedName,
      wrappedValue,
    ] = entries[0];

    if (
      wrappedValue &&
      typeof wrappedValue === "object"
    ) {
      return String(
        wrappedName ?? ""
      ).trim();
    }
  }

  return "";
}

function mergeOutputData(
  currentOutput: unknown,
  freshOutput: unknown,
): unknown {
  if (
    currentOutput &&
    freshOutput &&
    typeof currentOutput === "object" &&
    typeof freshOutput === "object" &&
    !Array.isArray(currentOutput) &&
    !Array.isArray(freshOutput)
  ) {
    return {
      ...(currentOutput as Record<string, unknown>),
      ...(freshOutput as Record<string, unknown>),
    };
  }

  return freshOutput;
}

export function mergeProtocolOutputsPreservingOrder(
  currentOutputs: unknown,
  freshOutputs: unknown,
): unknown[] {
  const current =
    Array.isArray(currentOutputs)
      ? currentOutputs
      : [];

  const fresh =
    Array.isArray(freshOutputs)
      ? freshOutputs
      : [];

  if (fresh.length === 0) {
    return [];
  }

  if (current.length === 0) {
    return [...fresh];
  }

  const freshByName =
    new Map<string, unknown>();

  for (const freshOutput of fresh) {
    const outputName =
      getOutputName(freshOutput);

    if (
      outputName &&
      !freshByName.has(outputName)
    ) {
      freshByName.set(
        outputName,
        freshOutput,
      );
    }
  }

  const merged: unknown[] = [];

  for (const currentOutput of current) {
    const outputName =
      getOutputName(currentOutput);

    if (!outputName) {
      continue;
    }

    const freshOutput =
      freshByName.get(outputName);

    if (freshOutput === undefined) {
      continue;
    }

    merged.push(
      mergeOutputData(
        currentOutput,
        freshOutput,
      ),
    );

    freshByName.delete(outputName);
  }

  for (const freshOutput of fresh) {
    const outputName =
      getOutputName(freshOutput);

    if (!outputName) {
      merged.push(freshOutput);
      continue;
    }

    if (!freshByName.has(outputName)) {
      continue;
    }

    merged.push(
      freshByName.get(outputName),
    );

    freshByName.delete(outputName);
  }

  return merged;
}

export function mergeProtocolRuntimeSummary(
  protocol: unknown,
  summary: unknown,
): unknown {
  if (
    !protocol ||
    typeof protocol !== "object"
  ) {
    return protocol;
  }

  if (
    !summary ||
    typeof summary !== "object"
  ) {
    return protocol;
  }

  const current =
    protocol as Record<string, unknown>;

  const fresh =
    summary as Record<string, unknown>;

  const status =
    String(
      fresh.status ??
      current.status ??
      ""
    );

  const outputs =
    Array.isArray(fresh.outputs)
      ? mergeProtocolOutputsPreservingOrder(
          current.outputs,
          fresh.outputs,
        )
      : current.outputs;

  return {
    ...current,
    status,
    outputs,
  };
}
