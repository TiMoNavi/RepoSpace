export async function saveOrder(order: { id: string; items: string[] }): Promise<void> {
  await Promise.resolve(order);
}
