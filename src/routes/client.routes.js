const { Router } = require('express');
const { telegramAuth } = require('../middlewares/auth.middleware');
const cartController = require('../controllers/cartController');

const router = Router();

router.use(telegramAuth);

router.get('/me', cartController.me);
router.post('/onboarded', cartController.completeOnboarding);
router.get('/categories', cartController.categories);
router.get('/transactions', cartController.transactions);
router.delete('/transactions/:id', cartController.removeTransaction);
router.post('/day/confirm', cartController.confirmDay);
router.patch('/settings', cartController.updateSettings);

module.exports = router;
