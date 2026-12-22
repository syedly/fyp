/**
 * The 50 Feham classrooms (npm run seed:rooms): 1C1…1C10 on floor 1 up to 5C1…5C10 on floor 5, Main Block,
 * 25–50 seats each (the same rooms the structure seed plans). Only missing rooms are added; existing ones are kept.
 */
const { runSeed } = require('./seedUtils');
const Classroom = require('../models/Classroom');
const { planClassrooms } = require('./seed-structure');

async function seedRooms() {
  let created = 0;
  for (const room of planClassrooms()) {
    const res = await Classroom.updateOne({ roomNumber: room.roomNumber }, { $setOnInsert: room }, { upsert: true, runValidators: true });
    if (res.upsertedCount) created += 1;
  }
  const total = await Classroom.countDocuments({ status: 'Active' });
  console.log(`Classrooms: ${created} added, ${50 - created} already existed. Active rooms now: ${total}.`);
}

runSeed('seed classrooms', seedRooms);
