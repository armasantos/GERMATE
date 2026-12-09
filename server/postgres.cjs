function postgresDatabase(client) {
  return {
    prepare(text) {
      // Queries originate in the application. Bind every value separately.
      const insertIgnore=text.startsWith('INSERT OR IGNORE');
      let ordinal=0;
      const sql=text.replace(/^INSERT OR IGNORE/,'INSERT').replace(/\?/g,()=>'$'+ ++ordinal)+
        (insertIgnore?' ON CONFLICT DO NOTHING':'');
      return {
        async get(...params){return (await client.$queryRawUnsafe(sql,...params))[0];},
        all(...params){return client.$queryRawUnsafe(sql,...params);},
        run(...params){return client.$executeRawUnsafe(sql,...params);}
      };
    },
    transaction(work){
      return client.$transaction(tx=>work(postgresDatabase(tx)),{isolationLevel:'Serializable',timeout:10000});
    }
  };
}
module.exports={postgresDatabase};
