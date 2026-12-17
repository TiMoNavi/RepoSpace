import { createOrder } from '../service/order-service.js';

export async function submitCheckout(cart: string[]): Promise<string> {
  const order = await createOrder(cart);
  return `Order ${order.id} confirmed`;
}
