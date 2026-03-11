const express = require('express');
const path = require('path');

const app = express();
const PORT = 3000;

// Serve everything in /public as static files
app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, () => {
  console.log(`CSV Quiz Reviewer running at http://localhost:${PORT}`);
});

