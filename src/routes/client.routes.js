const express = require('express');
const { telegramAuth } = require('../middlewares/auth.middleware');
const client = require('../controllers/clientController');
const chat = require('../controllers/chatController');

const { reply } = client;
const router = express.Router();

router.use(telegramAuth);
// Снимков в сообщении бывает до тридцати, каждый до 860 КБ текста
router.use('/chat', express.json({ limit: '30mb' }));
router.use(express.json({ limit: '1mb' }));

router.get('/state', reply(client.refreshSchool));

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

router.get('/countries', client.listCountries);
router.patch('/settings', reply(client.updateSettings));
router.put('/memory/:id', reply(client.correctFact));
router.delete('/memory/:id', reply(client.forgetFact));
router.post('/voice', reply(client.connectVoice));
router.delete('/voice', reply(client.disconnectVoice));
router.post('/school', reply(client.connectSchool));
router.put('/school', reply(client.setSchoolCard));
router.delete('/school', reply(client.disconnectSchool));
router.put('/credit', reply(client.setCredit));
router.post('/credit/check', reply(client.checkCredit));
router.get('/credit/voice', chat.sayEmpty);

// Голос приходит как есть, без JSON: десять минут записи — это 19 МБ
router.get('/chat', chat.list);
router.post('/chat', reply(chat.send));
router.post('/chat/hear', express.raw({ type: 'audio/*', limit: '20mb' }), chat.hearWords);
router.post('/chat/new', reply(chat.startNew));
router.post('/chat/:id/undo', reply(chat.undoMessage));
router.put('/chat/:id', chat.rewrite);
router.post('/chat/speak', chat.readAloud);
router.post('/live', chat.startLive);
router.post('/live/hello', chat.sayHello);
router.post('/live/state', chat.noteLive);
router.post('/live/spent', chat.spendLive);

module.exports = router;
