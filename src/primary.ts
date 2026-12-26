export function primary(
  files: { filename: string; bytes: number; identified?: boolean }[],
) {
  const rank = (file: (typeof files)[number]) => {
    const name = file.filename
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "");
    // All candidates have already been identified as PDFs.
    return (
      (file.identified ? 15 : 0) +
      (/(fatura|invoice|recibo|bill|pagamento)/.test(name) ? 5 : 0) -
      (/(ads|promo|marketing|terms|condicoes|welcome|folheto)/.test(name)
        ? 6
        : 0) +
      Math.min(1, file.bytes / 1_000_000)
    );
  };
  return files.reduce(
    (best, f, i) => (rank(f) > rank(files[best]) ? i : best),
    0,
  );
}
