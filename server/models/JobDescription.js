const mongoose = require('mongoose');

// Kept apart from Position so the positions list stays light
const jobDescriptionSchema = new mongoose.Schema({
  position: { type: mongoose.Schema.Types.ObjectId, ref: 'Position', required: true, unique: true },
  text: { type: String, trim: true, maxlength: 30000, default: '' },
  files: [{
    storageKey: { type: String, required: true },
    fileName: { type: String, required: true },
    mimeType: { type: String, required: true },
    uploadedAt: { type: Date, default: Date.now }
  }]
}, { timestamps: true });

module.exports = mongoose.model('JobDescription', jobDescriptionSchema);
