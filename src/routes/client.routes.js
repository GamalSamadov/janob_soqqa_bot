const { Router } = require('express');
const { telegramAuth } = require('../middlewares/auth.middleware');
const client = require('../controllers/clientController');

const { reply } = client;
const router = Router();

router.use(telegramAuth);

router.get('/state', reply());

router.post('/records', reply(client.createRecord));
router.put('/records/:id', reply(client.updateRecord));
router.delete('/records/:id', reply(client.removeRecord));

router.post('/payments', reply(client.createPayment));
router.put('/payments/:id', reply(client.updatePayment));
router.delete('/payments/:id', reply(client.removePayment));
router.post('/payments/:id/pay', reply(client.pay));

router.post('/goals', reply(client.createGoal));
router.put('/goals/:id', reply(client.updateGoal));
router.delete('/goals/:id', reply(client.removeGoal));
router.post('/goals/:id/done', reply(client.completeGoal));
router.post('/goals/:id/reopen', reply(client.reopenGoal));

router.patch('/settings', reply(client.updateSettings));

module.exports = router;
