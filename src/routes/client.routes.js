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
router.post('/records/:id/account', reply(client.moveRecord));

router.post('/accounts', reply(client.createAccount));
router.put('/accounts/:id', reply(client.updateAccount));
router.put('/accounts/:id/look', reply(client.lookAccount));
router.put('/cards', reply(client.orderCards));
router.delete('/accounts/:id', reply(client.removeAccount));

router.post('/transfers', reply(client.createTransfer));
router.put('/transfers/:id', reply(client.updateTransfer));
router.delete('/transfers/:id', reply(client.removeTransfer));

router.post('/payments', reply(client.createPayment));
router.put('/payments/:id', reply(client.updatePayment));
router.delete('/payments/:id', reply(client.removePayment));
router.post('/payments/:id/pay', reply(client.pay));

router.post('/goals', reply(client.createGoal));
router.put('/goals', reply(client.orderGoals));
router.put('/goals/:id', reply(client.updateGoal));
router.delete('/goals/:id', reply(client.removeGoal));
router.post('/goals/:id/done', reply(client.completeGoal));
router.post('/goals/:id/reopen', reply(client.reopenGoal));
router.post('/goals/:id/release', reply(client.releaseGoal));

router.post('/debts', reply(client.createDebt));
router.put('/debts/:id', reply(client.updateDebt));
router.put('/debts/:id/look', reply(client.lookDebt));
router.delete('/debts/:id', reply(client.removeDebt));
router.post('/debts/:id/done', reply(client.closeDebt));
router.post('/debts/:id/reopen', reply(client.reopenDebt));

router.patch('/settings', reply(client.updateSettings));
router.delete('/memory/:id', reply(client.forgetFact));
router.post('/voice', reply(client.connectVoice));
router.delete('/voice', reply(client.disconnectVoice));

module.exports = router;
