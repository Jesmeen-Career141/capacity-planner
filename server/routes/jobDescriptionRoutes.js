const express = require('express');
const { requireAdmin } = require('../middleware/auth');
const { handleMulterUpload } = require('../middleware/cvUploadMiddleware');
const jd = require('../controllers/jobDescriptionController');

const router = express.Router();

// TAs may read, only admins may change
router.get('/:positionId', jd.requireCanRead, jd.getJobDescription);
router.get('/:positionId/files/:fileId', jd.requireCanRead, jd.getJobDescriptionFile);
router.put('/:positionId', requireAdmin, jd.requireCanRead, jd.saveText);
router.post('/:positionId/files', requireAdmin, jd.requireCanRead, handleMulterUpload, jd.addFiles);
router.delete('/:positionId/files/:fileId', requireAdmin, jd.requireCanRead, jd.deleteFile);

module.exports = router;
