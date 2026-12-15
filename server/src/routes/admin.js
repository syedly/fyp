const express = require('express');
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const {
  getAdminStats,
  getDashboardExtras,
  listFaculty,
  getFaculty,
  createFaculty,
  updateFaculty,
  deleteFaculty,
  listTeachers,
  listStudents,
  listAgenda,
  createAgenda,
  deleteAgenda,
} = require('../controllers/adminController');

const router = express.Router();

router.use(requireAuth, requireRole('Admin'));

router.get('/stats', getAdminStats);
router.get('/dashboard-extras', getDashboardExtras);

router.get('/faculty', listFaculty);
router.get('/faculty/:id', getFaculty);
router.post('/faculty', createFaculty);
router.patch('/faculty/:id', updateFaculty);
router.delete('/faculty/:id', deleteFaculty);

router.get('/teachers', listTeachers);
router.get('/students', listStudents);

router.get('/agenda', listAgenda);
router.post('/agenda', createAgenda);
router.delete('/agenda/:id', deleteAgenda);

module.exports = router;
