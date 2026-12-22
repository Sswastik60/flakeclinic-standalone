export const processPayment = (amount) => {
  const delay = Number.parseInt(process.env.FL_EVENT_DELAY_MS || '0', 10);

  const payment = {
    status: 'pending',
    amount: 0,
    done: null
  };

  payment.done = new Promise((resolve) => {
    setTimeout(() => {
      payment.status = 'success';
      payment.amount = amount;
      resolve();
    }, delay);
  });

  return payment;
};
