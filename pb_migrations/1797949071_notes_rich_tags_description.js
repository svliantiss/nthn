/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = app.findCollectionByNameOrId("pbc_3395098727")

  collection.fields.add(new Field({
    "autogeneratePattern": "",
    "help": "",
    "hidden": false,
    "id": "text3192048162",
    "max": 0,
    "min": 0,
    "name": "description",
    "pattern": "",
    "presentable": false,
    "primaryKey": false,
    "required": false,
    "system": false,
    "type": "text"
  }))

  collection.fields.add(new Field({
    "help": "",
    "hidden": false,
    "id": "json3192048163",
    "maxSize": 0,
    "name": "tags",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "json"
  }))

  collection.fields.add(new Field({
    "autogeneratePattern": "",
    "help": "",
    "hidden": false,
    "id": "text3192048164",
    "max": 0,
    "min": 0,
    "name": "body_format",
    "pattern": "",
    "presentable": false,
    "primaryKey": false,
    "required": false,
    "system": false,
    "type": "text"
  }))

  const tabField = collection.fields.getByName("tab")
  unmarshal({ "values": ["personal", "work", "notes", "tasks"] }, tabField)
  app.save(collection)

  const records = app.findRecordsByFilter("notes", "tab = 'personal' || tab = 'work'", "", 0, 0)
  for (const record of records) {
    record.set("tab", "notes")
    app.save(record)
  }

  const updated = app.findCollectionByNameOrId("pbc_3395098727")
  unmarshal({ "values": ["notes", "tasks"] }, updated.fields.getByName("tab"))
  return app.save(updated)
}, (app) => {
  const records = app.findRecordsByFilter("notes", "tab = 'notes'", "", 0, 0)
  for (const record of records) {
    record.set("tab", "personal")
    app.save(record)
  }

  const collection = app.findCollectionByNameOrId("pbc_3395098727")
  unmarshal({ "values": ["personal", "work", "tasks"] }, collection.fields.getByName("tab"))
  app.save(collection)

  const updated = app.findCollectionByNameOrId("pbc_3395098727")
  updated.fields.removeByName("description")
  updated.fields.removeByName("tags")
  updated.fields.removeByName("body_format")
  return app.save(updated)
})
