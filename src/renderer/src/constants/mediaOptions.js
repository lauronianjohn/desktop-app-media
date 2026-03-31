export const mediaOptions = {
  // 4 distinct values from tb_media.json
  mediaType: ['Full Movie', 'Picture', 'Picture Set', 'Scene', 'Video'],

  // Valid production years found in tb_media.json (newest first, garbage removed)
  productionYear: [
    '2024', '2023', '2022', '2021', '2020', '2019', '2018', '2017',
    '2016', '2015', '2014', '2013', '2012', '2011', '2010', '2009',
    '2008', '2007', '2006', '2005', '2004', '2003', '2002', '2001',
    '2000', '1999', '1998', '1997', '1996', '1995', '1994', '1993',
    '1984', 'Unknown'
  ],

  // Normalised cast notation (M = male, F = female)
  castScene: [
    // Solo
    'F', 'M',
    // 2-person
    'MF',
    'FF',
    // 3-person
    'MFF', 'MMF',
    'FFF',
    // 4-person
    'MFFF', 'MMFF', 'MMMF',
    'FFFF',
    // 5-person
    'MFFFF', 'MMFFF', 'MMMFF', 'MMMMF',
    'FFFFF',
    // 6-person
    'MFFFFF', 'MMFFFF', 'MMMFFF', 'MMMMFF', 'MMMMMF',
    // Large groups (7+)
    'MFFFFFF', 'MMFFFFF', 'MMMFFFF', 'MMMMFFF', 'MMMMMFF', 'MMMMMMF',
    // Descriptive
    'All Female', 'Lesbian', 'Group', 'Unknown'
  ],

  // Cleaned cumshot locations (duplicates / typos removed from 95 raw values)
  cumShotLocation: [
    'Anal Creampie',
    'Back',
    'Belly',
    'Body',
    'Breast',
    'Butt',
    'Chest',
    'Condom',
    'Creampie',
    'Face',
    'Feet',
    'Glasses',
    'Hand',
    'Mouth',
    'Mouth (Cumswap)',
    'Neck',
    'Pussy',
    'Shoulder',
    'Vaginal Creampie',
    'None',
    'Unknown'
  ],

  // Ethnicity values present in tb_media (scene-level, simpler than actress-level)
  ethnicity: [
    'Asian',
    'Asian/Black',
    'Asian/Caucasian',
    'Asian/Latin',
    'Asian/Multi-Ethnic',
    'Asian/Polynesian',
    'Black',
    'Black/Asian',
    'Black/Latin',
    'Black/Multi-Ethnic',
    'Caucasian',
    'Caucasian/Asian',
    'Caucasian/Black',
    'Caucasian/Latin',
    'Caucasian/Multi-Ethnic',
    'Caucasian/Native American',
    'Caucasian/Polynesian',
    'Eurasian',
    'Indian',
    'Latin',
    'Latin/Asian',
    'Latin/Caucasian',
    'Middle Eastern',
    'Multi-Ethnic',
    'Native American',
    'North African',
    'Unknown'
  ]

  // NOTE — these fields have too many free-form values to enumerate.
  // Use a plain text input (with optional autocomplete) in the UI:
  //   studio      (1 085 unique values)
  //   topic       (510 unique values)
  //   clothing    (483 unique values)
  //   keywords    (free comma-separated tags)
}
