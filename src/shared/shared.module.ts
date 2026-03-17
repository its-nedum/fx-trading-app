import { Module, Global } from '@nestjs/common';
import { CacheModule } from './cache/cache.module';
import { CacheService } from './cache/cache.service';


@Global()
@Module({
    imports: [
        CacheModule,
    ],
    providers: [
        CacheService,
    ],
    exports: [
        CacheModule,
        CacheService,
    ],
})
export class SharedModule { }