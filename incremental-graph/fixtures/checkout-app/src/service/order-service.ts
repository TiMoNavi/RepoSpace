import { saveOrder } from '../data/order-repository.js';

export async function createOrder(cart: string[]): Promise<{ id: string }> {
  const order = { id: `ord-${cart.length}`, items: cart };
  await saveOrder(order);
  return order;
}
