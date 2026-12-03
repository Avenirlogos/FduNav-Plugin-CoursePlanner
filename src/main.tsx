import {startPlugin} from './shared/start'
import {CoursePlannerPage} from './CoursePlannerPage'
import {syncCourseBatch, type CoursePlannerTimetableAPI} from './course-batch-sync'

void startPlugin((client,username) => {
    const timetableApi: CoursePlannerTimetableAPI = {
        courseBatch: () => syncCourseBatch(client),
        cached: () => client.call('timetable.cached'),
        get: options => client.call('timetable.get',options),
        setStartDate: date => client.call('timetable.setStartDate',date),
        openSyllabus: id => client.call('timetable.openSyllabus',id),
        openReplay: id => client.call('timetable.openReplay',id)
    }
    window.timetable = timetableApi
    return <CoursePlannerPage username={username}/>
})
