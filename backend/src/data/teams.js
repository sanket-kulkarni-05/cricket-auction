const teamDefinitions = [
  { key: 'RCB', name: 'Royal Challengers Bengaluru', shortName: 'RCB' },
  { key: 'CSK', name: 'Chennai Super Kings', shortName: 'CSK' },
  { key: 'MI', name: 'Mumbai Indians', shortName: 'MI' },
  { key: 'KKR', name: 'Kolkata Knight Riders', shortName: 'KKR' },
  { key: 'DC', name: 'Delhi Capitals', shortName: 'DC' },
  { key: 'PBKS', name: 'Punjab Kings', shortName: 'PBKS' },
  { key: 'RR', name: 'Rajasthan Royals', shortName: 'RR' },
  { key: 'SRH', name: 'Sunrisers Hyderabad', shortName: 'SRH' },
  { key: 'GT', name: 'Gujarat Titans', shortName: 'GT' },
  { key: 'LSG', name: 'Lucknow Super Giants', shortName: 'LSG' },
];

function getTeamConfig(teamKey) {
  return teamDefinitions.find((team) => team.key === String(teamKey || '').toUpperCase());
}

function getTeamCatalog() {
  return teamDefinitions;
}

module.exports = { getTeamCatalog, getTeamConfig };
