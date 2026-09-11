const { Router } = require('express');
const { adminAuth } = require('../middlewares/auth.middleware');
const adminController = require('../controllers/adminController');

const router = Router();

router.post('/login', adminController.login);

router.use(adminAuth);

router.get('/dashboard', adminController.dashboard);

router.get('/transactions', adminController.listTransactions);
router.get('/transactions/export', adminController.exportCsv);
router.post('/transactions', adminController.createTransaction);
router.put('/transactions/:id', adminController.updateTransaction);
router.delete('/transactions/:id', adminController.deleteTransaction);

router.get('/categories', adminController.listCategories);
router.post('/categories', adminController.createCategory);
router.put('/categories/:id', adminController.updateCategory);
router.delete('/categories/:id', adminController.deleteCategory);

router.get('/users', adminController.listUsers);

module.exports = router;
